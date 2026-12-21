import { Component, computed, signal } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { PoButtonModule, PoInfoModule } from "@po-ui/ng-components";
import {
  sample,
  dictionary,
  flatten,
  validate,
  parseReceipt,
  rebuild,
  type Key,
} from "./contract";

@Component({
  selector: "edy-inspector",
  imports: [PoButtonModule, PoInfoModule],
  templateUrl: "./inspector.html",
})
class Inspector {
  readonly original = signal(flatten(sample));
  readonly draft = signal(flatten(sample));
  readonly check = computed(() => validate(this.draft()));
  readonly modified = computed(
    () =>
      dictionary.filter(([k]) => this.draft()[k] !== this.original()[k]).length,
  );
  readonly query = signal("");
  readonly fields = computed(() =>
    dictionary.filter(([key, label]) =>
      normalize(key + " " + label).includes(normalize(this.query().trim())),
    ),
  );
  readonly source = signal("Exemplo do laboratório");
  readonly loading = signal(false);
  readonly problem = signal("");
  readonly theme = signal(localStorage.getItem("theme") || "grafite");
  readonly brl = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  constructor() {
    this.applyTheme(this.theme());
  }
  applyTheme(value: string) {
    const theme = ["ardosia", "nevoa"].includes(value) ? value : "grafite";
    this.theme.set(theme);
    document.documentElement.dataset["theme"] = theme;
  }
  currency(cents: number) {
    return Number.isSafeInteger(cents) && cents > 0
      ? this.brl.format(cents / 100)
      : "Indefinido";
  }
  edit(key: Key, value: string) {
    this.draft.update((f) => ({ ...f, [key]: value }));
  }
  reset() {
    this.draft.set({ ...this.original() });
    this.query.set("");
    this.problem.set("");
  }
  example() {
    if (!this.canReplace()) return;
    this.original.set(flatten(sample));
    this.source.set("Exemplo do laboratório");
    this.reset();
  }
  canReplace() {
    return (
      !this.modified() ||
      window.confirm("Descartar suas alterações locais e abrir outro pedido?")
    );
  }
  async import(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || this.loading() || !this.canReplace()) return;
    this.loading.set(true);
    this.problem.set("");
    try {
      if (file.size > 65536) {
        this.problem.set("Selecione um recibo de até 64 KB.");
        return;
      }
      this.original.set(flatten(parseReceipt(await file.text())));
      this.source.set("Arquivo local · " + file.name);
      this.reset();
    } catch {
      this.problem.set(
        "O arquivo não é um pedido edy.lab.v1. Use Exportar JSON no Lab. O pedido anterior foi preservado.",
      );
    } finally {
      this.loading.set(false);
    }
  }
  save() {
    const receipt = rebuild(this.draft());
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(receipt, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = receipt.origem + "-conferido.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
function normalize(term: string) {
  return term
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}
bootstrapApplication(Inspector).catch((error) => console.error(error));
