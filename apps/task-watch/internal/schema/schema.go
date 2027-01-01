// Package schema holds the additive SQL shared by the installed owner and
// compatibility tools. Product migrations never touch execution data.
package schema

import _ "embed"

//go:embed product.sql
var Product string

//go:embed columns.json
var Columns []byte

//go:embed queues.sql
var Queues string

//go:embed journal.sql
var Journal string
