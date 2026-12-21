import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { z } from "zod";
const result = z.object({
  id: z.number(),
  area: z.enum([
    "sales",
    "lab",
    "wms",
    "tms",
    "bi",
    "fiscal",
    "connect",
    "flow",
    "helpdesk",
  ]),
  confidence: z.number().min(0).max(1),
});
type Answer = z.infer<typeof result>;
export function localRouter(enabled: boolean) {
  const python =
    process.platform === "win32"
      ? ".cache/ml/Scripts/python.exe"
      : ".cache/ml/bin/python";
  let child: ChildProcessWithoutNullStreams | undefined,
    seq = 0;
  const pending = new Map<number, (v: Answer | null) => void>();
  function close() {
    const proc = child;
    child = undefined;
    proc?.kill();
    for (const resolve of pending.values()) resolve(null);
  }
  function start() {
    if (
      !enabled ||
      !existsSync(python) ||
      !existsSync("ai/adapter/adapter_config.json")
    )
      return;
    const p = spawn(python, ["-u", "ai/model.py", "serve"], {
      windowsHide: true,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        PYTHONUTF8: "1",
        HF_HUB_OFFLINE: "1",
        HF_HUB_DISABLE_TELEMETRY: "1",
      },
    });
    child = p;
    p.stderr.resume();
    const stop = () => {
      if (child === p) close();
    };
    p.on("error", stop).on("exit", stop);
    p.stdin.on("error", stop);
    createInterface({ input: p.stdout }).on("line", (line) => {
      try {
        const v = result.parse(JSON.parse(line));
        pending.get(v.id)?.(v);
      } catch {
        /* Saída inválida usa o caminho local. */
      }
    });
  }
  return {
    close,
    async predict(text: string) {
      if (!child) start();
      if (!child || pending.size >= 6) return null;
      const id = ++seq;
      return new Promise<Answer | null>((resolve) => {
        const t = setTimeout(() => pending.get(id)?.(null), 30000);
        pending.set(id, (v) => {
          clearTimeout(t);
          pending.delete(id);
          resolve(v);
        });
        child!.stdin.write(JSON.stringify({ id, text }) + "\n");
      });
    },
  };
}
