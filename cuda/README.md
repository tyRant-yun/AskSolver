# River terminal audit

Run from the repository root in PowerShell. The experiment accepts only its built-in legal synthetic river fixtures. Cards 0 through 4 form the board. Each hero row returns compatible opponent reach mass, unnormalized showdown value (+1/0/-1), and unnormalized fold value (+1 or -1 per unit of mass). Hero reach does not enter these counterfactual sums. Ranks are synthetic. This stage does not implement a hand evaluator, betting tree or solver EV.

## CPU acceptance on the task machine

```powershell
cmake -S cuda -B target/cuda-cpu -G "MinGW Makefiles" "-DCMAKE_MAKE_PROGRAM=$((Get-Command make).Source)" "-DCMAKE_CXX_COMPILER=$((Get-Command g++).Source)" -DCMAKE_BUILD_TYPE=Release
cmake --build target/cuda-cpu
ctest --test-dir target/cuda-cpu -V
```

CMake 4.3.2, GCC 15.2.0. CTest passed all five fixtures in one test. Full range 1081 x 1081 maximum absolute discrepancy 4.45581973e-05; asymmetric 67 x 131 discrepancy 3.71038914e-06; explicit blockers/ties and both empty-range cases zero. Each of three fields in every row must be within 1e-5 + 1e-6 times compatible mass (absolute tolerance = 1e-5 + 1e-6 * mass). CPU executes the FP32 lane reduction; a separate FP64 scalar oracle compares card IDs directly and totals wins, losses and ties separately.

## CUDA acceptance on a provisioned host

Use an x64 Windows build host with VS 2022 C++ tools and a compatible installed CUDA Toolkit with VS integration and sm_89 support. Run from a Developer PowerShell at the repository root:

```powershell
cmake -S cuda -B target/cuda-device -G "Visual Studio 17 2022" -A x64 -T cuda -DRIVERLINE_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=89
cmake --build target/cuda-device --config Release
ctest --test-dir target/cuda-device -C Release -V
```

Measured device inventory: RTX 4060 Laptop, 8188 MiB, driver 596.36, compute capability 8.9. No nvcc, cl, nsys or ncu on PATH; no CUDA environment variable or default Windows Toolkit directory found. CUDA compilation, device agreement, memory behavior and timings remain unverified. No GPU speed measurement.

One 64-thread block reduces each hero row. Work is O(H*V), device arrays need (H+V)*sizeof(Hand) + H*sizeof(Result) bytes, shared scratch is 64*sizeof(Result) per block. For 1081 rows on each side (16-byte Hand and 12-byte Result), device array bytes total 47564. Preflight leaves 64 MiB free as an experimental margin, then checks actual allocations. Device failures exit nonzero. The CPU target above is the explicit fallback. Each nonempty GPU run reports one launch, kernel-only event time and payload bytes copied. These are distinct from measured bus bandwidth or end-to-end solver latency.

## Provenance

Original experiment based on the three local task documents. All vectors are generated locally. No third-party implementation was consulted or incorporated, so there are no third-party source files or corresponding source licenses to list. The CUDA target uses the host-provided CUDA runtime. No shared IR or product runtime integration.
