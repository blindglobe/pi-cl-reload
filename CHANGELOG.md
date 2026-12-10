# Changelog

## [0.1.0] - 2025-12-10

Initial release.

- Registers the `cl_reload` tool: compile-and-load or force-reload an
  ASDF system via Quicklisp (asdf fallback), under a selectable
  implementation (default SBCL `--non-interactive`).
- Quicklisp auto-discovery: `QUICKLISP_HOME`, `~/quicklisp`,
  `~/common-lisp/quicklisp`, MacPorts location.
- Success decided by a `CL-RELOAD:` marker line, not the exit code;
  compiler warnings extracted (capped at 40) alongside errors.
- System names validated against a conservative charset before
  interpolation into the generated (and reported) temp script.
