import json

from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import BasePermission
from rest_framework.response import Response


User = get_user_model()


def account_data(user):
    role = "superadmin" if user.is_superuser else "admin" if user.is_staff else "operator"
    return {"id": user.pk, "username": user.get_username(), "role": role, "active": user.is_active}


def can_manage_documents(user):
    return user.is_authenticated and user.is_active and (user.is_staff or user.is_superuser)


class DocumentAccess(BasePermission):
    # The unfiltered node API includes archived records and private attachments.
    def has_permission(self, request, view):
        return can_manage_documents(request.user)


class SuperadminAccess(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.is_active and request.user.is_superuser


class LoginInput(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(trim_whitespace=False)


class AccountInput(serializers.Serializer):
    username = serializers.CharField(max_length=150, validators=User._meta.get_field("username").validators)
    password = serializers.CharField(write_only=True, trim_whitespace=False, min_length=8)
    role = serializers.ChoiceField(choices=["operator", "admin"])
    active = serializers.BooleanField(default=True)

    def apply(self, user, data):
        fields = []
        for field in ("username", "active", "role"):
            if field in data:
                model_field = {"active": "is_active", "role": "is_staff"}.get(field, field)
                value = data[field] == "admin" if field == "role" else data[field]
                setattr(user, model_field, value)
                fields.append(model_field)
        if "password" in data:
            try:
                validate_password(data["password"], user)
            except ValidationError as error:
                raise serializers.ValidationError({"password": error.messages}) from error
            user.set_password(data["password"])
            fields.append("password")
        try:
            user.save(update_fields=fields if user.pk else None)
        except IntegrityError as error:
            raise serializers.ValidationError({"username": "Этот логин уже занят."}) from error
        return user

    def create(self, validated_data):
        return self.apply(User(), validated_data)

    def update(self, instance, validated_data):
        return self.apply(instance, validated_data)


@csrf_protect
@require_http_methods(["GET", "POST", "DELETE"])
def session(request):
    if request.method == "POST":
        try:
            data = json.loads(request.body)
        except (ValueError, UnicodeDecodeError):
            return JsonResponse({"detail": "Неверный формат запроса."}, status=400)
        credentials = LoginInput(data=data)
        if not credentials.is_valid():
            return JsonResponse({"detail": "Укажите логин и пароль."}, status=400)
        user = authenticate(request, **credentials.validated_data)
        if user is None:
            return JsonResponse({"detail": "Неверный логин или пароль."}, status=401)
        login(request, user)
    elif request.method == "DELETE":
        logout(request)
        user = None
    else:
        user = request.user if request.user.is_authenticated else None
    return JsonResponse(
        {"user": account_data(user) if user else None, "csrfToken": get_token(request)},
        headers={"Cache-Control": "no-store"},
    )


@api_view(["GET", "POST"])
@permission_classes([SuperadminAccess])
def accounts(request):
    if request.method == "GET":
        return Response([account_data(user) for user in User.objects.filter(is_superuser=False).order_by("username")])
    entry = AccountInput(data=request.data)
    entry.is_valid(raise_exception=True)
    return Response(account_data(entry.save()), status=status.HTTP_201_CREATED)


@api_view(["PATCH"])
@permission_classes([SuperadminAccess])
def account(request, pk):
    user = get_object_or_404(User, pk=pk, is_superuser=False)
    entry = AccountInput(user, data=request.data, partial=True)
    entry.is_valid(raise_exception=True)
    return Response(account_data(entry.save()))
