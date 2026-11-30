"""ToDo: an assignment is a ToDo row (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/frappe_platform/models.py:818-879`. ToDo is internal and has no
resource route: assignments are created only by the document assignment services and the
model and rule hooks, with their documented authorization (`core/withheld.py`).
"""

from django.db import models

from accounts.models import User
from core.models import BaseDocument
from core.naming import Hash

TODO_STATUS_CHOICES = [("Open", "Open"), ("Closed", "Closed"), ("Cancelled", "Cancelled")]
TODO_PRIORITY_CHOICES = [("High", "High"), ("Medium", "Medium"), ("Low", "Low")]


class ToDo(BaseDocument):
    """**Assignment lives here**, not in `_assign`, which is only a display cache of it.

    A user's delete deletes the ToDos allocated to them (CASCADE) and clears `assigned_by`
    on the others (SET_NULL), as the old backend and upstream's `User.on_trash`.
    `assignment_rule` keeps the rule's name, even after the rule is deleted.
    """

    DOCTYPE = "ToDo"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("reference_type", "reference_name"),)
    READONLY_FIELDS = ("assignment_rule",)
    # Assignment Rule is in upstream's ignore_links_on_delete: its ToDos keep the rule's
    # name after the rule is gone, and stay closable and cancellable (Codex R-33).
    ALLOW_DANGLING_LINK_FIELDS = ("assignment_rule",)

    status = models.CharField(
        max_length=50, choices=TODO_STATUS_CHOICES, default="Open", db_index=True
    )
    priority = models.CharField(max_length=50, choices=TODO_PRIORITY_CHOICES, default="Medium")
    date = models.DateField(null=True, blank=True)
    allocated_to = models.ForeignKey(
        User, on_delete=models.CASCADE, null=True, blank=True, related_name="todos", db_index=True
    )
    assigned_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="assigned_todos"
    )
    description = models.TextField(blank=True, default="")
    reference_type = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_name = models.CharField(max_length=140, blank=True, default="", db_index=True)
    assignment_rule = models.CharField("Assignment Rule", max_length=140, null=True, blank=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]
        indexes = [
            # The Lead/Deal hierarchy rule's assignment subquery (SALES) reads this.
            models.Index(
                fields=["reference_type", "reference_name", "status"],
                name="todo_reference_status_idx",
            ),
        ]
