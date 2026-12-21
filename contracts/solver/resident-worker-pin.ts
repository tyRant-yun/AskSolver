// FP32 worker with non-overlapping reach lanes for asymmetric ranges (01f6e6d).
export const residentWorkerSource = "5ea7da55b22f8fcb798d9fd50eca5e739417bb5f";
export const mainlineWorkerSource = "32e5b2186b122906cb5d4c12aca0b2f5a6b8318c";
// Unmodified git archive of mainlineWorkerSource, study and cuda/worker sources.
export const residentEvaluationSourceSha256 =
  "177166f201a67022b7e212fa304b29d51b17e511a3a4953ee99bd288c86b35ee";
export const dcfrMaxRounds = 4096;
export const checkpointStride = (limit: number) =>
  Math.max(25, Math.ceil(limit / 64));
export const riverBinary16Storage = "river-binary16/1";
export const riverBinary16MaxRounds = 256;
