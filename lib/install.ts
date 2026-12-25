/** The browser's own "add to home screen", kept for when somebody asks for it. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

let held: InstallPrompt | null = null;
const listeners = new Set<(possible: boolean) => void>();
const tell = (): void => listeners.forEach((listener) => listener(held !== null));

if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (event) => {
    // Without this Chrome puts its own banner over the bottom of the screen, which is
    // where the button somebody is reaching for is.
    event.preventDefault();
    held = event as InstallPrompt;
    tell();
  });
  addEventListener("appinstalled", () => {
    held = null;
    tell();
  });
}

export const canInstall = (): boolean => held !== null;

export function onInstallable(listener: (possible: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function install(): Promise<void> {
  const prompt = held;
  held = null;
  tell();
  await prompt?.prompt();
}
