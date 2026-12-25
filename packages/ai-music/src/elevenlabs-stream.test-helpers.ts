export function encodeSseFrame(input: {
  event?: string;
  data: string;
  id?: string;
}): string {
  const lines = [];
  if (input.id) {
    lines.push(`id: ${input.id}`);
  }
  if (input.event) {
    lines.push(`event: ${input.event}`);
  }
  for (const dataLine of input.data.split("\n")) {
    lines.push(`data: ${dataLine}`);
  }
  lines.push("", "");
  return lines.join("\n");
}

export function encodeNdjsonEvent(payload: unknown): string {
  return `${JSON.stringify(payload)}\n`;
}
