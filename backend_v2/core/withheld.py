"""Document types deliberately withheld from resource routing."""


WITHHELD_DOCUMENT_TYPES = {
    "Version": "the timeline reads it server-side; no route",
    "ToDo": (
        "internal: assignments are created only by the document assignment services and "
        "the model and rule hooks, with their documented authorization "
        "(specs/ASSIGNMENTS.md section 4)"
    ),
    "Assignment Rule": (
        "its routes are ACTIVITIES' (System Manager and Administrator only); until then the "
        "engine reads it server-side (specs/ASSIGNMENTS.md section 4)"
    ),
}
