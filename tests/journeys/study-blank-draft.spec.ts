import { test, expect } from "@playwright/test";

test("ordinary new study starts empty and refuses an incomplete physical spot", async ({ page }) => {
  await page.goto("/solver/real?new=1");
  const edit=page.getByLabel("研究配置面板",{exact:true});
  const pot=edit.getByLabel("根底池 bb",{exact:true});
  const stack=edit.getByLabel("有效后手 bb",{exact:true});
  const board=edit.getByLabel("公共牌",{exact:true});
  await expect(pot).toHaveValue(""); await expect(stack).toHaveValue(""); await expect(board).toHaveValue("");
  await expect(pot).toHaveAttribute("required","");
  await edit.getByRole("tab",{name:"计算",exact:true}).click();
  await expect(edit.getByRole("button",{name:"保存输入并预检",exact:true})).toBeDisabled();
  await edit.getByRole("tab",{name:"局面与双方范围",exact:true}).click();
  await pot.fill("8"); await stack.fill("92"); await board.fill("2c 2c 7h");
  await expect(board).toHaveAttribute("aria-invalid","true");
  await board.fill("2c 3d 7h");
  await expect(board).toHaveAttribute("aria-invalid","false");
  await expect(pot).toHaveAttribute("aria-invalid","false");
  await expect(stack).toHaveAttribute("aria-invalid","false");
  await edit.getByText("研究模板",{exact:true}).click();
  await edit.getByRole("button",{name:/入门 · 转牌小范围/}).click();
  await expect(board).toHaveValue("Ac 9h 7d 4c");
  await expect(pot).toHaveValue("2"); await expect(stack).toHaveValue("10");
});
