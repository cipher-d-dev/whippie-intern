"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, Copy, Loader2, X } from "lucide-react";
import type { Human } from "@vladmandic/human";
import { faceBackend, loadHuman } from "@/lib/face/human";
import { reportFaceProblem } from "@/features/face/face";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FaceCaptureResult {
  /** JPEG data URL, at most 640 px wide */
  photo: string;
  /** Face fingerprints (1024 numbers each) from one or more frames; empty if the phone couldn't compute them */
  descriptors: number[][];
  liveness: { blink: boolean; real: number; live: number };
  /** LIVE: the live camera check. PHOTO: a normal photo, used when the live check didn't work on this phone. */
  capture: "LIVE" | "PHOTO";
}

type Step = "loading" | "position" | "blink" | "hold" | "done" | "error";

const FRAMES_NEEDED = 3;
const FRAME_GAP_MS = 250;
/** How long the camera tries once the face check has loaded. */
const TIMEOUT_MS = 60_000;
/** How long the first download of the face check may take on slow data. */
const LOAD_TIMEOUT_MS = 120_000;
/** Blink is asked for, but not required: after this long it carries on without (HR sees it wasn't confirmed). */
const BLINK_GRACE_MS = 7_000;
/** "Look straight at the camera" is relaxed after this long. */
const CENTRE_GRACE_MS = 6_000;
const MIN_FACE_WIDTH = 0.2;   // face must fill at least this share of the frame width
const MIN_SCORE = 0.6;
/** After this many failed tries, offer a normal photo instead. */
const FALLBACK_AFTER = 2;

const PROMPT: Record<Step, string> = {
  loading: "Getting the camera ready…",
  position: "Fit your face inside the circle",
  blink: "Now blink",
  hold: "Hold still",
  done: "Got it",
  error: "",
};

/** Apps' built-in browsers (Facebook, Instagram, Google app, Android web views) often block the camera. */
function inAppBrowser() {
  if (typeof navigator === "undefined") return false;
  return /FBAN|FBAV|Instagram|GSA\/|; wv\)|Line\//.test(navigator.userAgent);
}

function deviceInfo() {
  const n = navigator as Navigator & { deviceMemory?: number };
  return { memoryGb: n.deviceMemory, cores: n.hardwareConcurrency, backend: faceBackend || undefined, inAppBrowser: inAppBrowser() };
}

/** Shrinks a picture to at most 640 px wide and returns it as a JPEG data URL. */
function toJpeg(source: CanvasImageSource, w: number, h: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 640 / w);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, photo: canvas.toDataURL("image/jpeg", 0.82) };
}

/**
 * Full-screen live camera. It asks for a straight look and a blink, takes a few
 * frames and returns a photo plus face fingerprints. It's forgiving on budget
 * phones: blink and centring are only asked for, never required, and after two
 * failed tries the intern can take a normal photo instead, which HR checks by eye.
 * Every failure is reported (step, phone, load time) so problems can be fixed.
 */
export function FaceCapture({
  title,
  context,
  onDone,
  onCancel,
}: {
  title: string;
  context: "ENROL" | "CHECK_IN";
  onDone: (r: FaceCaptureResult) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("loading");
  const [error, setError] = useState<string>("");
  const [slow, setSlow] = useState(false);
  const [hint, setHint] = useState<string>("");
  const [attempt, setAttempt] = useState(1);
  const [failures, setFailures] = useState(0);
  const [modelBroken, setModelBroken] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const stepRef = useRef<Step>("loading");
  const timing = useRef({ started: 0, loadMs: 0 });
  // Keep the latest callbacks without restarting the camera on every parent render.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const report = useCallback((outcome: "FAILED" | "CANCELLED" | "FALLBACK" | "SUCCESS", stepName: string, reason?: string) => {
    void reportFaceProblem({
      context,
      outcome,
      step: stepName,
      reason,
      loadMs: timing.current.loadMs || undefined,
      durationMs: timing.current.started ? Date.now() - timing.current.started : undefined,
      attempt,
      device: deviceInfo(),
    });
  }, [context, attempt]);

  const stopStream = useCallback(() => {
    const v = videoRef.current;
    (v?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    if (v) v.srcObject = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let human: Human | null = null;
    const slowTimer = setTimeout(() => setSlow(true), 6000);
    timing.current = { started: Date.now(), loadMs: 0 };

    const setS = (s: Step) => { stepRef.current = s; setStep(s); };
    const fail = (msg: string, stepName: string, reason?: string) => {
      if (cancelled) return;
      setError(msg);
      setS("error");
      setFailures((n) => n + 1);
      stopStream();
      report("FAILED", stepName, reason);
    };

    (async () => {
      setS("loading");
      setError("");
      if (!navigator.mediaDevices?.getUserMedia) {
        return fail(
          inAppBrowser() ? "This app's built-in browser can't open the camera. Open Whippie in Chrome or Safari." : "This phone's browser can't open the camera. Try Chrome or Safari.",
          "camera", "getUserMedia missing",
        );
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 960 } },
          audio: false,
        });
      } catch (e) {
        const name = (e as DOMException)?.name;
        return fail(name === "NotAllowedError"
          ? "Camera access is blocked. Allow the camera for this site in your browser settings, then try again."
          : inAppBrowser()
            ? "The camera didn't open in this app's built-in browser. Open Whippie in Chrome or Safari."
            : "We couldn't open the front camera. Close other apps using it and try again.",
          "camera", name);
      }
      if (cancelled) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      try {
        human = await Promise.race([
          loadHuman(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("load timeout")), LOAD_TIMEOUT_MS)),
        ]);
      } catch (e) {
        setModelBroken(true);
        return fail("We couldn't load the face check on this phone. You can take a normal photo instead.", "load", (e as Error)?.message);
      }
      if (cancelled) return;
      timing.current.loadMs = Date.now() - timing.current.started;
      clearTimeout(slowTimer);
      setSlow(false);
      setS("position");

      const started = Date.now();
      let blinked = false;
      let firstOkAt = 0;
      let current: Step = "position";
      const frames: number[][] = [];
      let lastFrameAt = 0;
      let real = 0;
      let live = 0;

      while (!cancelled) {
        const elapsed = Date.now() - started;
        if (elapsed > TIMEOUT_MS) {
          return fail(
            "We couldn't get a clear picture. Find good light, hold the phone at eye level and try again.",
            current, `timed out (${frames.length} frames, blink ${blinked})`,
          );
        }
        let res;
        try {
          res = await human.detect(video);
        } catch (e) {
          setModelBroken(true);
          return fail("The face check stopped working on this phone. You can take a normal photo instead.", "detect", (e as Error)?.message);
        }
        const faces = res.face ?? [];
        const w = video.videoWidth || 1;
        const face = faces.length === 1 ? faces[0] : undefined;
        const centred = elapsed > CENTRE_GRACE_MS || res.gesture?.some((g) => "face" in g && g.gesture === "facing center");
        const bigEnough = face ? face.box[2] / w >= MIN_FACE_WIDTH : false;
        const ok = !!face && face.score >= MIN_SCORE && bigEnough && !!centred;

        if (res.gesture?.some((g) => ("iris" in g || "face" in g) && String(g.gesture).startsWith("blink"))) {
          if (ok || current !== "position") blinked = true;
        }
        if (ok && !firstOkAt) firstOkAt = Date.now();

        // Say exactly what's wrong while positioning.
        const why = faces.length === 0 ? "Fit your face inside the circle"
          : faces.length > 1 ? "Only one person in the picture"
          : !bigEnough ? "Move a little closer"
          : !centred ? "Look straight at the camera"
          : face && face.score < MIN_SCORE ? "Find better light on your face"
          : "";
        setHint((h) => (h === why ? h : why));

        // Blink is asked for but not required on phones where it isn't detected.
        const blinkDone = blinked || (firstOkAt > 0 && Date.now() - firstOkAt > BLINK_GRACE_MS);
        let next: Step = current;
        if (!ok) next = "position";
        else if (!blinkDone) next = "blink";
        else next = "hold";

        if (next === "hold" && face?.embedding?.length && Date.now() - lastFrameAt >= FRAME_GAP_MS) {
          frames.push([...face.embedding]);
          lastFrameAt = Date.now();
          real = Math.max(real, face.real ?? 0);
          live = Math.max(live, face.live ?? 0);
        }
        if (next !== current) {
          current = next;
          setS(next);
        }

        if (frames.length >= FRAMES_NEEDED) {
          const { photo } = toJpeg(video, w, video.videoHeight || w);
          setS("done");
          stopStream();
          report("SUCCESS", "done", blinked ? undefined : "no blink detected");
          doneRef.current({ photo, descriptors: frames, liveness: { blink: blinked, real, live }, capture: "LIVE" });
          return;
        }
        await new Promise((r) => setTimeout(r, 60));
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
      stopStream();
    };
  }, [attempt, stopStream, report]);

  /**
   * Fallback: a normal photo from the phone's own camera app. We still try to
   * read a face fingerprint from it; if the face check can't run at all, the
   * photo goes without one and HR compares it by eye.
   */
  const sendPhoto = async (file: File) => {
    setProcessingPhoto(true);
    try {
      const bmp = await createImageBitmap(file);
      const { canvas, photo } = toJpeg(bmp, bmp.width, bmp.height);
      let descriptors: number[][] = [];
      let real = 0;
      if (!modelBroken) {
        try {
          const human = await Promise.race([loadHuman(), new Promise<never>((_, r) => setTimeout(() => r(new Error("timeout")), 30_000))]);
          const res = await human.detect(canvas);
          const face = res.face?.length === 1 ? res.face[0] : undefined;
          if (face?.embedding?.length) descriptors = [[...face.embedding]];
          real = face?.real ?? 0;
        } catch { /* send without a fingerprint */ }
      }
      report("FALLBACK", "photo", descriptors.length ? "normal photo with fingerprint" : "normal photo without fingerprint");
      stopStream();
      doneRef.current({ photo, descriptors, liveness: { blink: false, real, live: 0 }, capture: "PHOTO" });
    } catch {
      setError("We couldn't read that photo. Try again.");
    } finally {
      setProcessingPhoto(false);
    }
  };

  const offerPhoto = failures >= FALLBACK_AFTER || modelBroken;
  const showInAppTip = step === "error" && inAppBrowser();

  // Rendered on <body> so it sits above the tab bar whatever page opens it.
  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[70] flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-4 pb-2 pt-4 safe-top">
        <p className="text-base font-semibold">{title}</p>
        <button
          onClick={() => { if (stepRef.current !== "error" && stepRef.current !== "done") report("CANCELLED", stepRef.current); stopStream(); onCancel(); }}
          aria-label="Close camera"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" />
        {/* circle guide */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute aspect-[3/4] w-[72%] max-w-[340px] rounded-[50%] border-[3px] transition-colors",
            step === "hold" || step === "done" ? "border-[#4ADE80]" : step === "blink" ? "border-white" : "border-white/60",
          )}
          style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.55)" }}
        />
      </div>

      <div className="space-y-3 px-5 pb-8 pt-4 text-center safe-bottom" aria-live="polite">
        {step === "error" ? (
          <>
            <p className="text-[15px] leading-snug">{error}</p>
            {showInAppTip && (
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(location.href.replace(location.pathname, "/home"))}
                className="mx-auto flex items-center gap-1.5 text-[13px] text-white/80 underline"
              >
                <Copy className="h-3.5 w-3.5" /> Copy the link to open in Chrome or Safari
              </button>
            )}
            {offerPhoto && (
              <p className="text-[13px] text-white/70">
                The live check isn&apos;t working on this phone. A normal photo works too: HR will check it&apos;s you.
              </p>
            )}
            <div className="flex gap-2.5">
              {offerPhoto ? (
                <>
                  {!modelBroken && <Button variant="outline" className="flex-1 border-white/30 bg-transparent text-white hover:bg-white/10" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>}
                  <Button className="flex-1" onClick={() => photoInput.current?.click()} disabled={processingPhoto}>
                    {processingPhoto ? <Loader2 className="animate-spin" /> : <Camera />} Take a normal photo
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" className="flex-1 border-white/30 bg-transparent text-white hover:bg-white/10" onClick={onCancel}>Not now</Button>
                  <Button className="flex-1" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="flex items-center justify-center gap-2 text-lg font-semibold">
              {step === "loading" && <Loader2 className="h-5 w-5 animate-spin" />}
              {step === "position" && hint ? hint : PROMPT[step]}
            </p>
            <p className="text-[13px] text-white/70">
              {step === "loading"
                ? slow ? "The first time can take a minute or two on mobile data while the face check downloads." : "Allow the camera if your phone asks."
                : step === "blink" ? "If it doesn't notice your blink, just hold still: it carries on in a few seconds."
                : "Good light on your face, no cap or sunglasses."}
            </p>
          </>
        )}
        {/* The phone's own camera, front-facing where supported */}
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          capture="user"
          hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void sendPhoto(f); }}
        />
      </div>
    </div>,
    document.body,
  );
}
