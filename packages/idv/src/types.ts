export type DocumentCapture = {
  mrz: string;
  frontQuality: number;
  backQuality: number;
  screenshotConfidence: number;
  printScanConfidence: number;
  docEmbedding: number[];
  nfcVerified?: boolean;
};

export type SelfieCapture = {
  embedding: number[];
  passiveLiveness: number;
  activeLiveness: number;
};

export type CaptureBundle = {
  document: DocumentCapture;
  selfie: SelfieCapture;
  challengeResponses: string[];
};

export type IdvScores = {
  document: number;
  face: number;
  liveness: number;
  mrzChecksumValid: boolean;
  tamperScore: number;
  screenshotScore: number;
};

export type IdvResult = {
  scores: IdvScores;
  reasons: string[];
  suspect: boolean;
};

export interface IdvProvider {
  analyze(captures: CaptureBundle): Promise<IdvResult>;
}
