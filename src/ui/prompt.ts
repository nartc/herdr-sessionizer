import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

export async function promptText(
  message: string,
  defaultValue = ""
): Promise<string> {
  const rl = createInterface({ input, output });
  try {
    return (await rl.question(message)).trim() || defaultValue.trim();
  } finally {
    rl.close();
  }
}
