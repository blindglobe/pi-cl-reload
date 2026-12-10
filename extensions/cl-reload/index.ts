/**
 * cl-reload — quickload/reload runner for Common Lisp systems.
 *
 * Registers a `cl_reload` tool that compiles and loads (or force-reloads)
 * an ASDF system in one step and reports compile warnings and errors
 * compactly. Finds Quicklisp automatically (QUICKLISP_HOME, ~/quicklisp,
 * ~/common-lisp/quicklisp, MacPorts), falls back to asdf:load-system,
 * and decides success from an unambiguous marker line rather than a raw
 * exit code.
 *
 * Rationale: "did my change compile, cleanly?" is the most common REPL
 * need in CL development. Hand-running interpreters or writing a
 * /tmp diagnostic script per check is tedious; this makes it one tool
 * call with warnings surfaced (not just errors).
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import {
	DEFAULT_IMPLS,
	sanitizeSystemName,
	reloadSystem,
	formatReloadReport,
} from "./runner.ts";

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "cl_reload",
		label: "CL Reload",
		description:
			"Compile and load (or force-reload) a Common Lisp ASDF system via " +
			"Quicklisp (or asdf as fallback). Reports OK/FAILED with extracted " +
			"compiler warnings and errors, not raw build output. The generated " +
			"reload script is left in the temp directory for inspection.",
		promptSnippet: "Quickload or force-reload a CL system and report warnings",
		promptGuidelines: [
			"Use cl_reload after editing CL source to check that the system still compiles cleanly, instead of hand-running the interpreter or writing a diagnostic script.",
		],
		parameters: Type.Object({
			system: Type.String({
				description:
					"ASDF system name, with or without a leading colon (e.g. \"cl-dataframe\")",
			}),
			impl: Type.Optional(
				Type.String({
					description:
						"Implementation to run under (default: sbcl; known: sbcl, ecl, ccl, abcl)",
				}),
			),
			force: Type.Optional(
				Type.Boolean({
					description:
						"Force recompilation of the whole system (default: true)",
				}),
			),
			timeoutMs: Type.Optional(
				Type.Number({
					description: "Timeout in milliseconds (default: 300000)",
				}),
			),
		}),
		async execute(_toolCallId, params) {
			const system = sanitizeSystemName(params.system);
			if (system === null) {
				return {
					content: [
						{
							type: "text",
							text: `cl_reload: invalid system name "${params.system}" — use letters, digits, and - _ + * / . = ? $ only`,
						},
					],
					details: { error: true },
				};
			}

			const { result, error } = reloadSystem(system, {
				impl: params.impl,
				force: params.force ?? true,
				timeoutMs: params.timeoutMs,
			});
			if (result === null) {
				return {
					content: [{ type: "text", text: `cl_reload: ${error}` }],
					details: { error: true },
				};
			}

			return {
				content: [{ type: "text", text: formatReloadReport(result) }],
				details: { ok: result.ok, system, impl: result.impl, mode: result.mode },
			};
		},
	});
}
