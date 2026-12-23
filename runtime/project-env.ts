/** Accept the previous environment spelling for existing local setups. */
export function projectEnv(name: string): string | undefined {
  return process.env[`ASKSOLVER_${name}`] ?? process.env[`RIVERLINE_${name}`];
}
