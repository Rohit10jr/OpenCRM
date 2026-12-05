"""CRM Dashboard (specs/DASHBOARD.md §3.1; old `backend/crm_app/models/metadata.py:146-161`)."""

from django.db import models

from accounts.models import User
from core.models import BaseDocument
from core.naming import FieldValue


class CRMDashboard(BaseDocument):
    """A saved dashboard layout, named by its title. The one shipped row is the Manager
    Dashboard (`dashboard/layout.py`), written by `dashboard/0002`. No validation, as
    `backend/`: `user`'s `mandatory_depends_on` is metadata only. Who may read and change one
    is upstream's role table (`dashboard.permissions.DashboardRules`, PE-60)."""

    DOCTYPE = "CRM Dashboard"
    NAME_STRATEGY = FieldValue("title", label="Name")

    layout = models.TextField("Layout", blank=True, default="[]")
    title = models.CharField("Name", max_length=140, blank=True, default="")
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, null=True, blank=True, related_name="dashboards",
        verbose_name="User",
    )
    private = models.BooleanField("Private", default=False)

    class Meta(BaseDocument.Meta):
        ordering = ["name"]
