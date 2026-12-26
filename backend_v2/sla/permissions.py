"""Who may use SLA's resources (specs/SLA.md §4).

- CRM Service Level Agreement: Administrator, System Manager and Sales Manager, for every
  action, reads included (old `crm_app/permissions/metadata_docs.py:135-158`). The engine
  reads agreements through the model, so this rule never limits it.
- CRM Holiday List and CRM Communication Status: a CRM role for every action (PE-49).

The checks themselves are `core/roles.py`'s, shared with CONTACTS and SALES (L-9).
"""
