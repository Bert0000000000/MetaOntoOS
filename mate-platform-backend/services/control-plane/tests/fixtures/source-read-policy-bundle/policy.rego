package control_plane

import rego.v1

# Isolated source-read regression policy; not a deployment bundle.
decision := {
    "allow": input.action in {"publish", "read"},
    "deny": input.action == "retire",
    "source_digest": input.source_digest,
}
