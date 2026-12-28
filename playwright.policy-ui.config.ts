import { journeyConfig } from "./playwright.shared";
const config=journeyConfig(["archive-readiness.spec.ts","policy-value-ui.spec.ts","policy-value-actual-route.spec.ts","policy-window-ux.spec.ts"],5321,90000);
export default {...config,use:{...config.use,launchOptions:process.env.ASKSOLVER_CHROMIUM?{executablePath:process.env.ASKSOLVER_CHROMIUM,args:["--no-sandbox","--disable-dev-shm-usage"]}:undefined}};
