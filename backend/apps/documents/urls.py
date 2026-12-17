from rest_framework.routers import DefaultRouter
from .views import DocumentNodeViewSet

router = DefaultRouter()
router.register("nodes", DocumentNodeViewSet, basename="node")
urlpatterns = router.urls

