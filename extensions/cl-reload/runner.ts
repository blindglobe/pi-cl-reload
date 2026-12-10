/**
 * cl-reload — quickload/reload runner for Common Lisp systems.
 *
 * Compiles and loads (or force-reloads) an ASDF system in one step and
 * reports compile warnings and errors compactly, instead of a wall of
 * raw build output or a hand-written /tmp diagnostic script per call.
 *
 * Mechanism (same as cl-test-matrix: one process per call, no state):
 *   1. Generate a small portable reload script in the temp directory:
 *      load Quicklisp (from a probe list, or QUICKLISP_HOME), then
 *      (ql:quickload :system :force …) with an asdf:load-system
 *      fallback, printing an unambiguous CL-RELOAD marker line.
 *   2. Run it under the chosen implementation (default SBCL with
 *      --non-interactive).
 *   3. Parse the output: the marker decides success; warning/error
 *      lines are extracted for the report; the raw tail is kept for
 *      diagnostics.
 *
 * This module is pure orchestration — no pi imports — so it can be
 * unit-tested under Node directly.
 */

import { spawnSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

/** One implementation in the run list. */
export interface ImplSpec {
	name: string;
	candidates: string[];
	args: (script: string) => string[];
}

/** Implementations this runner knows about, in preference order. */
export const DEFAULT_IMPLS: ImplSpec[] = [
	{
		name: "sbcl",
		candidates: ["sbcl"],
		args: (script) => ["--non-interactive", "--load", script],
	},
	{ name: "ecl", candidates: ["ecl"], args: (script) => ["--load", script] },
	{ name: "ccl", candidates: ["ccl64", "ccl"], args: (script) => ["--load", script] },
	{ name: "abcl", candidates: ["abcl"], args: (script) => ["--load", script] },
];

/** Directories checked (after PATH) for implementation binaries. */
export const EXTRA_BIN_DIRS = ["/opt/local/bin", "/usr/local/bin", "/usr/bin", "/bin"];

/** Locate an implementation binary: PATH first, then well-known dirs. */
export function resolveBinary(spec: ImplSpec): string | null {
	for (const cand of spec.candidates) {
		const found = spawnSync("/bin/sh", ["-c", `command -v ${cand}`], {
			encoding: "utf8",
		});
		const path = (found.stdout ?? "").trim();
		if (found.status === 0 && path !== "") return path;
	}
	for (const dir of EXTRA_BIN_DIRS) {
		for (const cand of spec.candidates) {
			const full = join(dir, cand);
			try {
				if (existsSync(full) && statSync(full).isFile()) return full;
			} catch {
				// unreadable dir; skip
			}
		}
	}
	return null;
}

/**
 * Validate a system name for safe interpolation into the generated
 * script. Allowed: letters, digits, and the punctuation CL system names
 * use (- _ + * / . = ? $). Rejects anything else (quotes, parens, …) so
 * no arbitrary code can ride along.
 */
export function sanitizeSystemName(name: string): string | null {
	const cleaned = name.startsWith(":") ? name.slice(1) : name;
	if (cleaned === "") return null;
	if (!/^[A-Za-z0-9_+*\-/.=?$]+$/.test(cleaned)) return null;
	return cleaned;
}

/** Quicklisp setup locations to probe, in order. */
export function quicklispSetups(env: Record<string, string | undefined>): string[] {
	const home = homedir();
	const candidates: string[] = [];
	const fromEnv = env.QUICKLISP_HOME;
	if (fromEnv !== undefined && fromEnv !== "") {
		candidates.push(join(fromEnv, "setup.lisp"));
	}
	candidates.push(join(home, "quicklisp", "setup.lisp"));
	candidates.push(join(home, "common-lisp", "quicklisp", "setup.lisp"));
	candidates.push("/opt/local/share/quicklisp/setup.lisp");
	// De-duplicate, keep order.
	const seen = new Set<string>();
	return candidates.filter((p) => (seen.has(p) ? false : (seen.add(p), true)));
}

/**
 * Generate the reload script. Portable by design: no uiop, no
 * implementation-specific readers. Success/failure is decided by the
 * CL-RELOAD marker lines, not the exit code (a handled error still
 * exits 0 on some implementations).
 */
export function generateScript(setups: string[], system: string, force: boolean): string {
	const quoted = setups.map((s) => `"${s.replace(/(["\\])/g, "\\$1")}"`).join(" ");
	return `;;;; cl-reload: generated script — safe to delete.
(defparameter *cl-reload-target* '${system})
(defparameter *cl-reload-force* ${force ? "t" : "nil"})
(defparameter *cl-reload-setups* (list ${quoted}))
(handler-case
    (progn
      (unless (find-package :quicklisp)
        (dolist (setup *cl-reload-setups*)
          (when (probe-file setup)
            (load setup)
            (return))))
      (cond
        ((find-package :quicklisp)
         (if *cl-reload-force*
             (ql:quickload *cl-reload-target* :force t)
             (ql:quickload *cl-reload-target*))
         (format t "~&CL-RELOAD: ok ~A (quickload)~%" *cl-reload-target*))
        (t
         (format t "~&CL-RELOAD: note: quicklisp not found; using asdf~%")
         (asdf:load-system *cl-reload-target* :force *cl-reload-force*)
         (format t "~&CL-RELOAD: ok ~A (asdf)~%" *cl-reload-target*))))
  (error (c)
    (format t "~&CL-RELOAD: error loading ~A: ~A~%" *cl-reload-target* c)))
`;
}

/** Write the generated script to the temp directory; return its path. */
export function writeScript(src: string): string {
	const path = join(tmpdir(), `cl-reload-${Date.now()}.lisp`);
	writeFileSync(path, src);
	return path;
}

/** Run the reload script under one implementation. */
export function runReload(
	scriptPath: string,
	spec: ImplSpec,
	binary: string,
	timeoutMs: number,
): { output: string; exitCode: number | null } {
	const res = spawnSync(binary, spec.args(scriptPath), {
		encoding: "utf8",
		timeout: timeoutMs,
		maxBuffer: 32 * 1024 * 1024,
	});
	const stdout = typeof res.stdout === "string" ? res.stdout : "";
	const stderr = typeof res.stderr === "string" ? res.stderr : "";
	const output =
		stdout + (stderr.length > 0 ? (stdout.endsWith("\n") || stdout === "" ? "" : "\n") + stderr : "");
	return { output, exitCode: typeof res.status === "number" ? res.status : null };
}

/** Extract warning/error lines from build output for the report. */
export function extractIssues(output: string): string[] {
	const lines = output.split("\n").filter((l) =>
		/\b(warning|error|caught|debugger)\b/i.test(l),
	);
	// Cap to keep the report readable; the full output stays on disk.
	return lines.slice(0, 40);
}

/** Last n non-empty lines of output, for the raw-tail fallback. */
export function outputTail(output: string, n = 15): string {
	const lines = output.split("\n").filter((l) => l.trim() !== "");
	return lines.slice(-n).join("\n");
}

/** One reload outcome. */
export interface ReloadResult {
	system: string;
	impl: string;
	binary: string;
	scriptPath: string;
	ok: boolean;
	/** "quickload" | "asdf" | "error" | "no-marker" */
	mode: string;
	issues: string[];
	output: string;
}

/** Reload a system; decides success from the marker, not the exit code. */
export function reloadSystem(
	system: string,
	opts: {
		impl?: string;
		force?: boolean;
		timeoutMs?: number;
		env?: Record<string, string | undefined>;
	},
): { result: ReloadResult | null; error: string | null } {
	const specs = DEFAULT_IMPLS;
	const implName = opts.impl ?? "sbcl";
	const spec = specs.find((s) => s.name === implName);
	if (spec === undefined) {
		return {
			result: null,
			error: `unknown implementation "${implName}" (known: ${specs.map((s) => s.name).join(", ")})`,
		};
	}
	const binary = resolveBinary(spec);
	if (binary === null) {
		return { result: null, error: `implementation binary not found: ${spec.candidates.join(" or ")}` };
	}

	const script = generateScript(quicklispSetups(opts.env ?? process.env), system, opts.force ?? true);
	const scriptPath = writeScript(script);
	const { output } = runReload(scriptPath, spec, binary, opts.timeoutMs ?? 300_000);

	const okMarker = output.match(/^CL-RELOAD: ok (\S+) \((\w+)\)/m);
	const errMarker = output.match(/^CL-RELOAD: error loading (\S+): (.*)$/m);
	const mode = okMarker ? okMarker[2] : errMarker ? "error" : "no-marker";

	return {
		result: {
			system,
			impl: spec.name,
			binary,
			scriptPath,
			ok: okMarker !== null,
			mode,
			issues: extractIssues(output),
			output,
		},
		error: null,
	};
}

/** Render a reload result as a human/LLM-readable report. */
export function formatReloadReport(r: ReloadResult): string {
	const parts: string[] = [];
	if (r.ok) {
		parts.push(`cl_reload: ${r.system} loaded on ${r.impl} (${r.mode}) — OK`);
	} else {
		parts.push(`cl_reload: ${r.system} on ${r.impl} — FAILED (${r.mode})`);
	}
	parts.push(`  binary: ${r.binary}`);
	parts.push(`  script: ${r.scriptPath}`);
	if (r.issues.length > 0) {
		parts.push(`  issues (${r.issues.length}${r.issues.length >= 40 ? "+, truncated" : ""}):`);
		for (const line of r.issues) parts.push(`    ${line.trim()}`);
	} else if (!r.ok) {
		parts.push("  raw tail:");
		for (const line of outputTail(r.output).split("\n")) parts.push(`    ${line}`);
	}
	return parts.join("\n");
}
