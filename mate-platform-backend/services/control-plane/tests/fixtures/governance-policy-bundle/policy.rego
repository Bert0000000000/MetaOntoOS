package control_plane

import rego.v1

# Isolated governed-publication fixture; not deployed policy provenance.
decision := {
    "allow": input.action in {"publish", "delegate"},
    "deny": false,
    "source_digest": input.source_digest,
}
