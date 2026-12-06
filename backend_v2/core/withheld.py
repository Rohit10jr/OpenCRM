"""Document types deliberately withheld from resource routing."""


WITHHELD_DOCUMENT_TYPES = {
    "Version": "the timeline reads it server-side; no route",
    "ToDo": (
        "internal: assignments are created only by the document assignment services and "
        "the model and rule hooks, with their documented authorization "
        "(specs/ASSIGNMENTS.md section 4)"
    ),
    "Data Import Log": (
        "internal: written only by the import job; read through data-imports/<name>/logs/ "
        "and preview/, System Manager or Administrator only (specs/DATA_IMPORT.md section 3.1)"
    ),
}
