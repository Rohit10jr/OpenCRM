"""Small document models installed only by the test settings."""

from django.conf import settings
from django.db import models

from core.fields import EncryptedCharField
from core.models import (
    AutoIncrementDocument,
    BaseDocument,
    SingletonDocument as BaseSingletonDocument,
    TreeDocument,
)
from core.naming import (
    DataImportTimestamp,
    FieldValue,
    Format,
    Hash,
    NamingSeries,
    Prompt,
)
from sla.models import SLAFieldsMixin


class SeriesDocument(BaseDocument):
    DOCTYPE = "Foundation Series"
    NAME_STRATEGY = NamingSeries("FOUNDATION-.YYYY.-")
    label = models.CharField(max_length=140, blank=True, default="")


class FieldDocument(BaseDocument):
    DOCTYPE = "Foundation Field"
    NAME_STRATEGY = FieldValue("title")
    title = models.CharField(max_length=140)


class HashDocument(BaseDocument):
    DOCTYPE = "Foundation Hash"
    NAME_STRATEGY = Hash()
    label = models.CharField(max_length=140, blank=True, default="")


class TrackedDocument(BaseDocument):
    DOCTYPE = "Foundation Tracked"
    NAME_STRATEGY = Hash()
    TRACKED_FIELDS = ("label", "amount", "effective_date", "assigned_to")
    label = models.CharField(max_length=140, blank=True, default="")
    amount = models.DecimalField(
        max_digits=18, decimal_places=6, null=True, blank=True
    )
    effective_date = models.DateField(null=True, blank=True)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="+",
        null=True,
        blank=True,
    )
    notes = models.TextField(blank=True, default="")


class FormatDocument(BaseDocument):
    DOCTYPE = "Foundation Format"
    NAME_STRATEGY = Format("{document_type}-{layout_type}")
    document_type = models.CharField(max_length=140)
    layout_type = models.CharField(max_length=140)


class PromptDocument(BaseDocument):
    DOCTYPE = "Foundation Prompt"
    NAME_STRATEGY = Prompt()
    label = models.CharField(max_length=140, blank=True, default="")


class AutoIncrementDocumentFixture(AutoIncrementDocument):
    DOCTYPE = "Foundation Auto Increment"
    label = models.CharField(max_length=140, blank=True, default="")


class DataImportDocument(BaseDocument):
    DOCTYPE = "Foundation Data Import"
    NAME_STRATEGY = DataImportTimestamp()
    reference_doctype = models.CharField(max_length=140)


class Widget(BaseDocument):
    DOCTYPE = "Foundation Widget"
    NAME_STRATEGY = NamingSeries("WIDGET-.YYYY.-")
    SEARCH_FIELD = "widget_name"
    SHOW_TITLE_FIELD_IN_LINK = False
    POLYMORPHIC_CHILD_TABLES = {"poly_rows": "tests_support.WidgetNote"}
    widget_name = models.CharField(max_length=140, blank=True, default="")
    status = models.CharField(max_length=50, blank=True, default="Open")
    amount = models.DecimalField(max_digits=18, decimal_places=6, null=True, blank=True)
    quantity = models.IntegerField(null=True, blank=True)
    active = models.BooleanField(default=True)
    due_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True, default="")
    external_id = models.CharField(max_length=140, null=True, blank=True, unique=True)
    #: A field with choices: a kanban on it takes its columns from them (CONFIGURATION 4.8).
    priority = models.CharField(
        max_length=20,
        choices=[("Low", "Low"), ("Medium", "Medium"), ("High", "High")],
        blank=True,
        default="Medium",
    )
    widget_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="+",
        null=True,
        blank=True,
    )


class SearchableDocument(BaseDocument):
    DOCTYPE = "Foundation Searchable Document"
    NAME_STRATEGY = Hash()
    SEARCH_FIELD = "title"
    title = models.CharField(max_length=140, blank=True, default="")
    disabled = models.BooleanField(default=False)


class WidgetRow(BaseDocument):
    DOCTYPE = "Foundation Widget Row"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name",
        "owner",
        "modified_by",
        "creation",
        "modified",
        "idx",
        "docstatus",
        "_assign",
        "_liked_by",
        "_comments",
        "_user_tags",
        "parent",
        "parentfield",
        "parenttype",
        "value",
        "related_widget",
    )
    parent = models.ForeignKey(Widget, on_delete=models.CASCADE, related_name="rows")
    parentfield = models.CharField(max_length=140, default="rows")
    parenttype = models.CharField(max_length=140, default="Foundation Widget")
    value = models.CharField(max_length=140)
    related_widget = models.ForeignKey(
        Widget,
        on_delete=models.PROTECT,
        related_name="linked_rows",
        null=True,
        blank=True,
    )


class WidgetNote(BaseDocument):
    DOCTYPE = "Foundation Widget Note"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    DYNAMIC_LINK_FIELDS = (("parenttype", "value"),)
    CHILD_FIELDS = (
        "name",
        "owner",
        "modified_by",
        "creation",
        "modified",
        "idx",
        "docstatus",
        "_assign",
        "_liked_by",
        "_comments",
        "_user_tags",
        "parent",
        "parenttype",
        "parentfield",
        "value",
    )
    parent = models.CharField(max_length=140)
    parenttype = models.CharField(max_length=140)
    parentfield = models.CharField(max_length=140)
    value = models.CharField(max_length=140)


class SingletonDocument(BaseSingletonDocument):
    DOCTYPE = "Foundation Singleton"
    value = models.CharField(max_length=140, blank=True, default="")
    manager_note = models.CharField(max_length=140, blank=True, default="")
    RESTRICTED_FIELDS = ("manager_note",)


class SecuredDocument(BaseDocument):
    DOCTYPE = "Foundation Secured"
    NAME_STRATEGY = Hash()
    SENSITIVE_FIELDS = ("secret", "encrypted_secret")
    READONLY_FIELDS = ("audit_value",)
    RESTRICTED_FIELDS = ("manager_note",)
    PRIVILEGED_WRITE_FIELDS = ("manager_value",)
    secret = models.CharField(max_length=140, blank=True, default="")
    encrypted_secret = EncryptedCharField(max_length=255, blank=True, default="")
    manager_note = models.CharField(max_length=140, blank=True, default="")
    audit_value = models.CharField(max_length=140, blank=True, default="")
    manager_value = models.CharField(max_length=140, blank=True, default="")


class PointingDocument(BaseDocument):
    DOCTYPE = "Foundation Pointing"
    NAME_STRATEGY = Hash()
    FETCH_FROM = {"widget_status": ("widget", "status")}
    widget = models.ForeignKey(
        Widget,
        on_delete=models.PROTECT,
        related_name="pointers",
        null=True,
        blank=True,
    )
    widget_status = models.CharField(max_length=50, blank=True, default="")


class EmailDocument(BaseDocument):
    DOCTYPE = "Foundation Email"
    NAME_STRATEGY = Hash()
    EMAIL_FIELDS = ("recipients",)
    recipients = models.TextField(blank=True, default="")


class TextLinkDocument(BaseDocument):
    DOCTYPE = "Foundation Text Link"
    NAME_STRATEGY = Hash()
    TEXT_LINK_FIELDS = {
        "widget_name": ("tests_support.Widget", "Widget"),
        "audit_widget_name": ("tests_support.Widget", "Audit Widget"),
    }
    ALLOW_DANGLING_LINK_FIELDS = ("audit_widget_name",)
    widget_name = models.CharField(max_length=140, blank=True, default="")
    audit_widget_name = models.CharField(max_length=140, blank=True, default="")


class TestTree(TreeDocument):
    DOCTYPE = "Foundation Test Tree"
    NAME_STRATEGY = Prompt()
    PARENT_FIELD = "parent_node"
    parent_node = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        related_name="children",
        null=True,
        blank=True,
    )


class TreeItem(BaseDocument):
    DOCTYPE = "Foundation Tree Item"
    NAME_STRATEGY = Prompt()
    ROW_RULES = "tests_support.permissions.OpenRows"
    tree = models.ForeignKey(TestTree, on_delete=models.PROTECT, related_name="items")
    widget = models.ForeignKey(
        Widget,
        on_delete=models.PROTECT,
        related_name="tree_items",
        null=True,
        blank=True,
    )
    label = models.CharField(max_length=140, blank=True, default="")


class DynamicReference(BaseDocument):
    DOCTYPE = "Foundation Dynamic Reference"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_name"),)
    reference_doctype = models.CharField(max_length=140)
    reference_name = models.CharField(max_length=140)


class ContactHolder(BaseDocument):
    """A document linking a Widget, with a `contact` field and its own `contacts` table,
    as a deal has (CONTACTS milestone 0, PE-25). `locked` refuses its delete to all but
    Administrator, and `frozen` refuses its write (PE-26)."""

    DOCTYPE = "Foundation Contact Holder"
    NAME_STRATEGY = Hash()
    widget = models.ForeignKey(
        Widget, on_delete=models.PROTECT, related_name="+", null=True, blank=True
    )
    contact = models.CharField(max_length=140, null=True, blank=True)
    locked = models.BooleanField(default=False)
    frozen = models.BooleanField(default=False)


class HolderGuard(BaseDocument):
    """Protects a ContactHolder from deletion (PE-26: another row protects the item)."""

    DOCTYPE = "Foundation Holder Guard"
    NAME_STRATEGY = Hash()
    ROW_RULES = "tests_support.permissions.OpenRows"
    holder = models.ForeignKey(ContactHolder, on_delete=models.PROTECT, related_name="+")


class PolyContactHolder(BaseDocument):
    """A document whose `contacts` table is polymorphic, declared on the model (PE-25)."""

    DOCTYPE = "Foundation Poly Contact Holder"
    NAME_STRATEGY = Hash()
    POLYMORPHIC_CHILD_TABLES = {"contacts": "tests_support.PolyContactRow"}
    widget = models.ForeignKey(
        Widget, on_delete=models.PROTECT, related_name="+", null=True, blank=True
    )


class PolyContactRow(BaseDocument):
    DOCTYPE = "Foundation Poly Contact Row"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name",
        "owner",
        "modified_by",
        "creation",
        "modified",
        "idx",
        "docstatus",
        "_assign",
        "_liked_by",
        "_comments",
        "_user_tags",
        "parent",
        "parenttype",
        "parentfield",
        "value",
    )
    parent = models.CharField(max_length=140)
    parenttype = models.CharField(max_length=140)
    parentfield = models.CharField(max_length=140)
    value = models.CharField(max_length=140, blank=True, default="")


class NotNullContactHolder(BaseDocument):
    """A `contact` column that cannot be empty: "remove contact" leaves it (PE-25)."""

    DOCTYPE = "Foundation Not Null Contact Holder"
    NAME_STRATEGY = Hash()
    ROW_RULES = "tests_support.permissions.OpenRows"
    widget = models.ForeignKey(
        Widget, on_delete=models.PROTECT, related_name="+", null=True, blank=True
    )
    contact = models.CharField(max_length=140, default="kept")


class ContactHolderRow(BaseDocument):
    DOCTYPE = "Foundation Contact Holder Row"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name",
        "owner",
        "modified_by",
        "creation",
        "modified",
        "idx",
        "docstatus",
        "_assign",
        "_liked_by",
        "_comments",
        "_user_tags",
        "holder",
        "parentfield",
        "parenttype",
        "value",
    )
    holder = models.ForeignKey(ContactHolder, on_delete=models.CASCADE, related_name="contacts")
    parentfield = models.CharField(max_length=140, default="contacts")
    parenttype = models.CharField(max_length=140, default="Foundation Contact Holder")
    value = models.CharField(max_length=140, blank=True, default="")


class StrayContact(BaseDocument):
    """Reaches a PointingDocument under the reverse name `contacts`, which is not that
    document's table (CONTACTS milestone 0, PE-25)."""

    DOCTYPE = "Foundation Stray Contact"
    NAME_STRATEGY = Hash()
    pointer = models.ForeignKey(
        PointingDocument, on_delete=models.CASCADE, related_name="contacts"
    )




class SLARecord(SLAFieldsMixin, BaseDocument):
    """The record SLA's engine works on until SALES brings Lead and Deal (specs/SLA.md §8
    Q2). It carries the mixin, the two fields the tests' editor conditions name, the save
    order Lead and Deal will follow, and its own rolling-response declaration."""

    DOCTYPE = "Foundation SLA Record"
    NAME_STRATEGY = Hash()
    POLYMORPHIC_CHILD_TABLES = {"rolling_responses": "sla.CRMRollingResponseTime"}

    status = models.CharField(max_length=140, blank=True, default="")
    organization = models.CharField(max_length=140, blank=True, default="")

    def validate(self) -> None:
        """Lead and Deal run their own validation here (SALES)."""

    def save(self, *args, user, **kwargs):
        return self.save_with_sla(super().save, self.validate, *args, user=user, **kwargs)


class ProductHolder(BaseDocument):
    """The parent CRM Products and CRM Status Change Log hang off until SALES builds Lead
    and Deal (specs/SALES.md, milestone 2): the two money columns the rows total into,
    and both tables declared as a Lead or Deal declares them."""

    DOCTYPE = "Foundation Product Holder"
    NAME_STRATEGY = Hash()
    POLYMORPHIC_CHILD_TABLES = {
        "products": "sales.CRMProducts",
        "status_change_log": "sales.CRMStatusChangeLog",
    }

    total = models.DecimalField(max_digits=18, decimal_places=6, null=True, blank=True)
    net_total = models.DecimalField(max_digits=18, decimal_places=6, null=True, blank=True)
