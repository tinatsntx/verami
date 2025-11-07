import { IdvProvider, CaptureBundle, IdvResult } from "../types";
import { parseMrz } from "../utils/mrz";

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let aMag = 0;
  let bMag = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    aMag += a[i] * a[i];
    bMag += b[i] * b[i];
  }
  if (!aMag || !bMag) return 0;
  return dot / (Math.sqrt(aMag) * Math.sqrt(bMag));
}

export class MockIdvProvider implements IdvProvider {
  async analyze(bundle: CaptureBundle): Promise<IdvResult> {
    const { document, selfie } = bundle;
    const mrz = parseMrz(document.mrz);

    const documentScore = Math.max(
      0,
      (document.frontQuality + document.backQuality) / 2 -
        document.screenshotConfidence * 0.3 -
        document.printScanConfidence * 0.2
    );

    const faceScore = cosineSimilarity(document.docEmbedding, selfie.embedding);
    const livenessScore = (selfie.passiveLiveness * 0.6 + selfie.activeLiveness * 0.4) / 1;

    const reasons: string[] = [];
    if (!mrz.checksum) reasons.push("mrz_checksum_failed");
    if (document.screenshotConfidence > 0.4) reasons.push("screen_capture_suspected");
    if (document.printScanConfidence > 0.5) reasons.push("printout_detected");
    if (faceScore < 0.5) reasons.push("face_not_matched");
    if (livenessScore < 0.6) reasons.push("liveness_low");

    const suspect =
      document.screenshotConfidence > 0.8 ||
      document.printScanConfidence > 0.8 ||
      (mrz.checksum && faceScore > 0.9 && livenessScore < 0.4);

    return {
      scores: {
        document: Number(documentScore.toFixed(3)),
        face: Number(faceScore.toFixed(3)),
        liveness: Number(livenessScore.toFixed(3)),
        mrzChecksumValid: mrz.checksum,
        tamperScore: Number(document.printScanConfidence.toFixed(3)),
        screenshotScore: Number(document.screenshotConfidence.toFixed(3))
      },
      reasons,
      suspect
    };
  }
}
