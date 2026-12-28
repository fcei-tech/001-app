// Apre un indirizzo nel browser del Mac: nella finestra di BATCH un link
// normale non si apre fuori dall'app.
export async function apriLink(url: string) {
  if ("__TAURI_INTERNALS__" in window) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("plugin:shell|open", { path: url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
