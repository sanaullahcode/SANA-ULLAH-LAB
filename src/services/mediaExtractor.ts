export async function extractSampledVideoKeyframes(
  file: File,
  maxFrames = 8
): Promise<{ timestampSec: number; jpegBase64: string }[]> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => {
      URL.revokeObjectURL(url);
    };

    video.onerror = () => {
      cleanup();
      resolve([]);
    };

    video.onloadedmetadata = async () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const count = Math.min(maxFrames, Math.max(2, Math.floor(duration) + 1));
      const canvas = document.createElement('canvas');
      const targetWidth = Math.min(320, video.videoWidth || 320);
      const targetHeight = Math.max(
        120,
        Math.round((targetWidth / Math.max(1, video.videoWidth || 320)) * (video.videoHeight || 180))
      );
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        resolve([]);
        return;
      }

      const frames: { timestampSec: number; jpegBase64: string }[] = [];
      for (let i = 0; i < count; i++) {
        const ts = Math.min(Math.max(0, duration - 0.05), (i / Math.max(1, count - 1)) * duration);
        await new Promise<void>((seekDone) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            seekDone();
          };
          video.addEventListener('seeked', onSeeked);
          video.currentTime = ts;
          setTimeout(onSeeked, 450);
        });
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        frames.push({
          timestampSec: Number(ts.toFixed(2)),
          jpegBase64: canvas.toDataURL('image/jpeg', 0.85),
        });
      }

      cleanup();
      resolve(frames);
    };
  });
}

export async function extractBrowserAudioPcm(file: File): Promise<{
  pcmSamples: number[];
  sampleRate: number;
  durationSec: number;
} | null> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const channelData = decoded.getChannelData(0);

    // Downsample to 16kHz (up to 15 seconds = 240,000 samples) for lightweight CPU FFT
    const targetRate = 16000;
    const step = Math.max(1, Math.floor(decoded.sampleRate / targetRate));
    const maxOut = targetRate * 15;
    const out: number[] = [];
    for (let i = 0; i < channelData.length && out.length < maxOut; i += step) {
      out.push(Number(channelData[i].toFixed(4)));
    }
    await ctx.close();
    return {
      pcmSamples: out,
      sampleRate: Math.round(decoded.sampleRate / step),
      durationSec: Number(decoded.duration.toFixed(2)),
    };
  } catch {
    return null;
  }
}
