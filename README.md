# pi-cl-reload

Quickload/reload runner for Common Lisp systems in
[pi](https://github.com/badlogic/pi-mono).

## What it does

Registers a **`cl_reload`** tool that answers the most common REPL
question in CL development — *"did my change compile, cleanly?"* — in
one tool call:

- Compiles and loads (or **force-reloads**, default) an ASDF system via
  `ql:quickload`, with `asdf:load-system` as fallback.
- Finds Quicklisp automatically: `QUICKLISP_HOME`, `~/quicklisp`,
  `~/common-lisp/quicklisp`, or the MacPorts location.
- Reports **OK / FAILED** decided by an unambiguous marker line (not a
  raw exit code), with **compiler warnings extracted** — not just
  errors — plus the script path for inspection.
- Runs under any installed implementation (default SBCL with
  `--non-interactive`; also `ecl`, `ccl`/`ccl64`, `abcl`).

Parameters (all optional except `system`): `system` (with or without a
leading colon), `impl`, `force` (default true), `timeoutMs` (default
300000). The system name is validated against a conservative charset so
nothing but a system name can ride into the generated script.

The generated reload script is written to the temp directory and its
path is reported, so every run is inspectable and reproducible.

## Install

```bash
pi install git:github.com/blindglobe/pi-cl-reload@v0.1.0
```

Or try it for one invocation without adding it to settings:

```bash
pi -e git:github.com/blindglobe/pi-cl-reload
```

Or from a local checkout while developing:

```bash
pi install ./pi-cl-reload
```

## Security note

Extensions run with your full system permissions and can execute
arbitrary code. Review the source before installing.

## Layout

```text
pi-cl-reload/
├── package.json
├── README.md
├── CHANGELOG.md
└── extensions/
    └── cl-reload/
        ├── index.ts      # entry point (cl_reload tool)
        └── runner.ts     # script generation, quicklisp probing, run + parse
```

Companion packages: [pi-cl-parens](https://github.com/blindglobe/pi-cl-parens) (paren balance),
[pi-cl-package-lint](https://github.com/blindglobe/pi-cl-package-lint) (portability rules),
[pi-cl-repl](https://github.com/blindglobe/pi-cl-repl) (persistent session),
[pi-cl-test-matrix](https://github.com/blindglobe/pi-cl-test-matrix) (multi-implementation tests).

## License

MIT
