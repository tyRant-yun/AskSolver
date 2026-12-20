// Legacy binary16 bundle and the FP32 tree merged in Solver main 377620f.
export const residentWorkerSource = "5ea7da55b22f8fcb798d9fd50eca5e739417bb5f";
export const mainlineWorkerSource = "7dbd00d9b3b5e1361b195c8666ae214003ea6a2b";
export const dcfrMaxRounds = 4096;
export const checkpointStride = (limit: number) =>
  Math.max(25, Math.ceil(limit / 64));
export const riverBinary16Storage = "river-binary16/1";
export const riverBinary16MaxRounds = 256;
