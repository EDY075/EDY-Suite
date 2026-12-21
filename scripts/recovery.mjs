import { basename, dirname, join, resolve } from "node:path";
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import {
  keyFor,
  required,
  separate,
  unpack,
  workspace,
  checkDB,
} from "../infra/vault-core.mjs";

async function main() {
  process.umask(0o077);
  if (process.argv.length > 4) throw Error();
  const archive = realpathSync(required(process.argv[2]));
  const key = keyFor(dirname(archive));
  const target = process.argv[3] ? resolve(process.argv[3]) : null;
  if (target) {
    const parent = realpathSync(dirname(target));
    separate(dirname(archive), join(parent, basename(target)));
    if (existsSync(target)) throw Error();
  }
  await workspace(dirname(archive), async (work) => {
    const index = await unpack(key, archive, basename(archive), work);
    if (target) {
      mkdirSync(target, { mode: 0o700 });
      const paths = [];
      try {
        for (const entry of index.items) {
          const out = join(target, entry.file);
          copyFileSync(join(work, entry.file), out, constants.COPYFILE_EXCL);
          paths.push(out);
          if (checkDB(out) !== entry.profile) throw Error();
        }
      } catch (e) {
        for (const path of paths) unlinkSync(path);
        rmdirSync(target);
        throw e;
      }
    }
    console.log(
      target
        ? "Cópia recuperada em diretório novo."
        : "Ensaio de restauração aprovado.",
      "Bases",
      index.items.length,
    );
  });
}
main().catch(() => {
  console.error(
    "Recuperação recusada. Confira o lote, a chave e o destino inédito.",
  );
  process.exitCode = 1;
});
