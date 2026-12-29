import { COUNTERS, GAUGES, TIMES } from '../consts/metrics.const';

type Labels<T extends { labelNames: readonly string[] }> = Record<T['labelNames'][number], string>;

export type CounterName = keyof typeof COUNTERS;
export type GaugeName = keyof typeof GAUGES;
export type TimeName = keyof typeof TIMES;

export type CounterLabels<T extends CounterName> = Labels<(typeof COUNTERS)[T]>;
export type GaugeLabels<T extends GaugeName> = Labels<(typeof GAUGES)[T]>;
export type TimeLabels<T extends TimeName> = Labels<(typeof TIMES)[T]>;

/** Numbers of how everything goes, for Prometheus, VictoriaMetrics or whoever reads their format */
export interface IMetricsService {
    count<T extends CounterName>(name: T, labels: CounterLabels<T>): void;
    /** It is there, although it has not happened yet */
    start<T extends CounterName>(name: T, labels: CounterLabels<T>): void;
    set<T extends GaugeName>(name: T, labels: GaugeLabels<T>, value: number): void;
    time<T extends TimeName>(name: T, labels: TimeLabels<T>, seconds: number): void;
    /** What this work takes, also when it fails */
    measure<T extends TimeName, R>(name: T, labels: TimeLabels<T>, work: () => Promise<R> | R): Promise<R>;
    /** All of them, as they are read */
    text(): Promise<string>;
    /** In a port of their own: whoever reaches the web can not see them. Returns how to stop it */
    serve(): Promise<() => void>;
}
