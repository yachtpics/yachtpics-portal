import { requireAdminPage } from "@/lib/requireAdminPage";
import ScreenRecorder from "./ScreenRecorder";

export const dynamic = "force-dynamic";

/**
 * Screen recorder — records a browser window to a video file, in the browser.
 * For the screen videos Google and Meta ask for in their app reviews. Windows'
 * own recorders don't work over Remote Desktop (Dec 27, 2026); this one runs
 * inside the page, so it does. Admin only; nothing is uploaded or stored, the
 * video is saved straight to the admin's own computer.
 */
export default async function RecorderPage() {
  await requireAdminPage();
  return (
    <div className="max-w-2xl">
      <h1 className="text-h1 text-ink-900 mb-2">Screen recorder</h1>
      <p className="text-sm text-ink-600 mb-6">
        Records a browser window to a video file on this computer. Nothing is uploaded.
      </p>
      <ScreenRecorder />
    </div>
  );
}
