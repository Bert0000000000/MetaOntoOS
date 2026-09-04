package control_plane

import rego.v1

# Controlled provider test policy. This is not a deployment policy bundle.
decision := {
    "allow": input.action == "publish",
    "deny": input.action == "retire",
    "source_digest": input.source_digest,
}
