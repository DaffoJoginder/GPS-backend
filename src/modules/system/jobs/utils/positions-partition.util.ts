export function upcomingPartitionWindows(now: Date, monthsAhead = 2) {
  const windows: { name: string; from: string; to: string }[] = [];
  for (let offset = 1; offset <= monthsAhead; offset += 1) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    windows.push({
      name: partitionName(start),
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
    });
  }
  return windows;
}

export function retentionPartitionName(now: Date, monthsAgo = 3) {
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1));
  return partitionName(cutoff);
}

export function partitionName(month: Date) {
  return `positions_${month.getUTCFullYear()}_${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
}
