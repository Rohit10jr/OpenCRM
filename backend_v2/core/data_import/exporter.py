"""The import template, ported from ``backend/crm_app/data_import/exporter.py`` (version-15's
Data Import ``Exporter``; specs/DATA_IMPORT.md §3.5).

The old module's seams, moved to v2's: field metadata from ``configuration.field_meta``; the
parent rows through ``core.query.fetch_rows`` over the routed resource's row-rule queryset and
field allowlists, as its list route reads them, for the requesting ``user``; child tables from
``core.children`` with their columns checked by ``core.query.resolve_fields``; the cells and
files from ``core.mixins.export``. Everything else is line for line the old one.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Iterable
from decimal import Decimal

from django.http import HttpResponse

from configuration import field_meta
from core import children
from core.doctypes import doctype_of, model_for_doctype
from core.mixins.export import CONTENT_TYPES, _cell, format_duration, to_xlsx_bytes
from core.query import fetch_rows, resolve_fields
from core.resources import routed_rule_map

# ``frappe/model/__init__.py``.  Kept separate, as upstream does, even though every
# display fieldtype is also a no-value fieldtype in version 15.
display_fieldtypes = (
    "Section Break",
    "Column Break",
    "Tab Break",
    "Attachment Gallery",
    "HTML",
    "Button",
    "Image",
    "Fold",
    "Heading",
)
no_value_fields = (
    "Section Break",
    "Column Break",
    "Tab Break",
    "Attachment Gallery",
    "HTML",
    "Table",
    "Table MultiSelect",
    "Button",
    "Image",
    "Fold",
    "Heading",
)

FORMULA_TRIGGER_CHARS = ("=", "+", "-", "@", "\t", "\r")


class _Dict(dict):
    __getattr__ = dict.get

    def __setattr__(self, key, value):
        self[key] = value


def _descriptor(doctype: str, field: dict) -> _Dict:
    return _Dict(
        fieldtype=field.get("fieldtype") or "Data",
        fieldname=field.get("fieldname"),
        label=(field.get("label") or "").strip(),
        parent=doctype,
        options=field.get("options"),
        reqd=field.get("reqd", 0),
        hide_days=field.get("hide_days", 0),
    )


def _escape_formula_injection(value):
    if isinstance(value, str) and value.startswith(FORMULA_TRIGGER_CHARS):
        return "'" + value
    return value


def _database_export_value(value):
    # Port only: Django returns Check and decimal cells as bool and Decimal, while
    # Frappe's database layer gives the exporter 0/1 and float values respectively.
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, Decimal):
        return float(value)
    return value


def to_csv(data: Iterable[Iterable]) -> bytes:
    """``frappe.utils.csvutils.to_csv`` without the list-export HTML conversion."""
    output = io.StringIO()
    writer = csv.writer(output, quoting=csv.QUOTE_NONNUMERIC)
    for row in data:
        writer.writerow([_escape_formula_injection(value) for value in row])
    return output.getvalue().encode("utf-8")


def resource_for(doctype):
    """The routed resource's ViewSet for an importable doctype: its row rule and field lists
    are what its list route applies."""
    return routed_rule_map().get(model_for_doctype(doctype))


def rule_queryset(viewset, user):
    """The doctype's rows `user` may list, narrowed by the resource's own row rule."""
    model = viewset.serializer_class.Meta.model
    condition = viewset.list_rule(user)
    queryset = model._default_manager.all()
    return queryset if condition is None else queryset.filter(condition)


class Exporter:
    def __init__(
        self,
        doctype,
        export_fields=None,
        export_data=False,
        export_filters=None,
        export_page_length=None,
        file_type="CSV",
        *,
        user,
    ):
        self.doctype = doctype
        self.user = user
        self.meta = field_meta.get_fields(doctype)
        self.export_fields = export_fields or {}
        self.export_filters = export_filters
        self.export_page_length = export_page_length
        self.file_type = file_type
        self.csv_array = []

        self.exportable_fields = self.get_all_exportable_fields()
        self.fields = self.serialize_exportable_fields()
        self.add_header()

        if export_data:
            self.data = self.get_data_to_export()
        else:
            self.data = []
        self.add_data()

    def get_all_exportable_fields(self):
        child_table_fields = {
            df["fieldname"]: df for df in self.meta if df.get("fieldtype") == "Table"
        }
        exportable_fields = _Dict()

        if not isinstance(self.export_fields, dict):
            return exportable_fields
        for key, fieldnames in self.export_fields.items():
            if not isinstance(fieldnames, list):
                continue
            if key == self.doctype:
                exportable_fields[key] = self.get_exportable_fields(key, fieldnames)
            elif key in child_table_fields:
                exportable_fields[key] = self.get_exportable_fields(
                    child_table_fields[key].get("options"), fieldnames
                )
        return exportable_fields

    def serialize_exportable_fields(self):
        fields = []
        for key, exportable_fields in self.exportable_fields.items():
            for exported in exportable_fields:
                df = _Dict(exported.copy())
                df.is_child_table_field = key != self.doctype
                if df.is_child_table_field:
                    df.child_table_df = _descriptor(
                        self.doctype, field_meta.get_field(self.doctype, key)
                    )
                fields.append(df)
        return fields

    def get_exportable_fields(self, doctype, fieldnames):
        if not doctype or model_for_doctype(doctype) is None:
            return []

        blocked_types = display_fieldtypes + no_value_fields
        fields = []
        for fieldname in fieldnames:
            # ``name`` is a standard field rather than a DocField upstream.  The port's
            # model-derived metadata includes it, so skip it here to avoid adding it twice.
            if fieldname == "name":
                continue
            raw = field_meta.get_field(doctype, fieldname)
            if raw and raw.get("fieldtype") not in blocked_types:
                fields.append(_descriptor(doctype, raw))

        if "name" in fieldnames:
            fields.insert(
                0,
                _Dict(
                    fieldtype="Data",
                    fieldname="name",
                    label="ID",
                    reqd=1,
                    parent=doctype,
                    hide_days=0,
                ),
            )
        return fields

    def get_data_to_export(self):
        table_fields = [
            field for field in self.exportable_fields if field != self.doctype
        ]
        data = self.get_data_as_docs()

        # Upstream checks ``frappe.permissions.can_export`` here.  The port has no
        # equivalent permission type; the route's System Manager/importable-doctype
        # gate and the permission-filtered list read below are the export authority.
        for doc in data:
            rows = self.add_data_row(self.doctype, None, doc, [], 0)
            for fieldname in table_fields:
                table_df = field_meta.get_field(self.doctype, fieldname)
                child_doctype = table_df.get("options")
                for index, child_row in enumerate(doc.get(fieldname, [])):
                    rows = self.add_data_row(
                        child_doctype,
                        child_row.get("parentfield"),
                        child_row,
                        rows,
                        index,
                    )
            yield from rows

    def add_data_row(self, doctype, parentfield, doc, rows, row_idx):
        if len(rows) < row_idx + 1:
            rows.append([""] * len(self.fields))
        row = rows[row_idx]

        for index, df in enumerate(self.fields):
            if df.parent != doctype:
                continue
            if df.is_child_table_field and df.child_table_df.fieldname != parentfield:
                continue
            value = doc.get(df.fieldname)
            if df.fieldtype == "Duration":
                value = format_duration(value or 0, bool(df.hide_days))
            row[index] = _cell(_database_export_value(value))
        return rows

    @staticmethod
    def _instance_value(instance, fieldname):
        model_field = type(instance)._meta.get_field(fieldname)
        return getattr(
            instance, model_field.attname if model_field.is_relation else fieldname
        )

    def get_data_as_docs(self):
        parent_fields = [
            df.fieldname for df in self.fields if df.parent == self.doctype
        ]
        selected = list(dict.fromkeys(["name", "owner", *parent_fields]))
        viewset = resource_for(self.doctype)
        queryset = rule_queryset(viewset, self.user)
        parent_data = fetch_rows(
            queryset,
            user=self.user,
            filters=self.export_filters,
            fields=selected,
            # The old read took every row when no page length was given; v2's `0` means all.
            limit_page_length=self.export_page_length or 0,
            order_by="creation desc",
            selectable=viewset.readable_fields,
            filterable=viewset.filterable_fields,
            sortable=viewset.sortable_fields,
        )

        # Child fields are read only through the child-table path.  Validate their columns
        # with the same field-security check as a list request first.
        model = queryset.model
        declared = getattr(viewset.serializer_class, "CHILD_TABLES", None)
        child_specs = children.child_table_specs(model, declared)
        for key in self.exportable_fields:
            if key == self.doctype:
                continue
            spec = child_specs.get(key)
            if spec:
                requested = [
                    df.fieldname for df in self.fields if df.parent == doctype_of(spec["model"])
                ]
                resolve_fields(spec["model"], requested, user=self.user)

        names = [row["name"] for row in parent_data]
        instances = {
            str(instance.pk): instance
            for instance in queryset.filter(pk__in=names)
        }
        for doc in parent_data:
            instance = instances.get(str(doc["name"]))
            if instance is None:
                continue
            exported = dict(doc)
            for key in self.exportable_fields:
                if key == self.doctype or key not in child_specs:
                    continue
                spec = child_specs[key]
                requested = [
                    df.fieldname for df in self.fields if df.parent == doctype_of(spec["model"])
                ]
                exported[key] = [
                    {
                        **{
                            fieldname: self._instance_value(child, fieldname)
                            for fieldname in requested
                        },
                        "parentfield": getattr(child, "parentfield", key),
                    }
                    for child in children.read_children(instance, spec)
                ]
            yield exported

    def add_header(self):
        header = []
        for df in self.fields:
            is_parent = not df.is_child_table_field
            if is_parent:
                label = df.label or df.fieldname
            else:
                table_label = df.child_table_df.label or df.child_table_df.fieldname
                label = f"{df.label or df.fieldname} ({table_label})"

            if label in header:
                label = (
                    df.fieldname
                    if is_parent
                    else f"{df.child_table_df.fieldname}.{df.fieldname}"
                )
            header.append(label)
        self.csv_array.append(header)

    def add_data(self):
        self.csv_array += self.data

    def get_csv_array(self):
        return self.csv_array

    def get_csv_array_for_export(self):
        csv_array = self.csv_array
        if not self.data:
            csv_array += [[]] * 2
        return csv_array

    def build_response(self):
        data = self.get_csv_array_for_export()
        if self.file_type == "CSV":
            extension, content = "csv", to_csv(data)
        elif self.file_type == "Excel":
            extension, content = "xlsx", to_xlsx_bytes(data, self.doctype)
        else:  # The route validates before constructing the exporter.
            return HttpResponse()

        response = HttpResponse(content, content_type=CONTENT_TYPES[extension])
        response["Content-Disposition"] = (
            f'attachment; filename="{self.doctype}.{extension}"'
        )
        return response
