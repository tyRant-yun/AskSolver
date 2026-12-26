import { journeyConfig } from "./playwright.shared";
const config=journeyConfig(["range-studio-production.spec.ts","research-ux.spec.ts"],5319,90000);
export default {...config,use:{...config.use,launchOptions:process.env.ASKSOLVER_CHROMIUM?{executablePath:process.env.ASKSOLVER_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]}:undefined}};
