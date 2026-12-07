import Lake
open Lake DSL

package «intercloud» where
  version := v!"0.1.0"

lean_lib «Intercloud» where
  srcDir := "."

@[default_target]
lean_exe «intercloud» where
  root := `Main
