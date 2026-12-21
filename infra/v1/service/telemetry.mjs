import {
  NodeTracerProvider,
  BatchSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
const base = "http://collector:4318/v1/";
const resource = resourceFromAttributes({
  "service.name": "edy-reconciliation",
});
const traces = new NodeTracerProvider({
  resource,
  spanProcessors: [
    new BatchSpanProcessor(new OTLPTraceExporter({ url: base + "traces" })),
  ],
});
traces.register();
export const tracer = traces.getTracer("edy");
const meters = new MeterProvider({
  resource,
  readers: [
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: base + "metrics" }),
      exportIntervalMillis: 3000,
      exportTimeoutMillis: 2500,
    }),
  ],
});
const meter = meters.getMeter("edy");
const count = meter.createCounter("edy_events");
for (const result of ["accepted", "confirmed", "duplicate", "conflict"])
  count.add(0, { result });
export const record = (result) => count.add(1, { result });
export const duration = meter.createHistogram("edy_request_duration", {
  unit: "ms",
});
export const pending = meter.createGauge("edy_pending");
export const flush = () =>
  Promise.allSettled([traces.shutdown(), meters.shutdown()]);
