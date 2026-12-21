terraform {
  required_version = "~> 1.14.0"
}

locals {
  panels = [
    ["Aceites únicos", "sum(edy_events_total{result=\"accepted\"})"],
    ["Recibos confirmados", "sum(edy_events_total{result=\"confirmed\"})"],
    ["Reenvios idênticos", "sum(edy_events_total{result=\"duplicate\"})"],
    ["Conflitos", "sum(edy_events_total{result=\"conflict\"})"],
    ["Aguardando conciliação", "sum(edy_pending)"],
    ["Latência HTTP p95 em ms", "histogram_quantile(0.95, sum by(le) (rate(edy_request_duration_milliseconds_bucket[1m])))"]
  ]
}

resource "terraform_data" "dashboard" {
  input = {
    uid           = "edy-events"
    title         = "EDY Suite · Conciliação de eventos"
    editable      = false
    schemaVersion = 39
    refresh       = "5s"
    time          = { from = "now-15m", to = "now" }
    panels = [for i, row in local.panels : {
      id         = i + 1
      title      = row[0]
      type       = i < 4 ? "stat" : "timeseries"
      datasource = { uid = "edy", type = "prometheus" }
      gridPos    = { x = i < 4 ? 6 * i : (i - 4) * 12, y = i < 4 ? 0 : 5, w = i < 4 ? 6 : 12, h = i < 4 ? 5 : 10 }
      targets    = [{ expr = row[1], refId = "A" }]
    }]
  }
}

output "dashboard" {
  value = terraform_data.dashboard.output
}
