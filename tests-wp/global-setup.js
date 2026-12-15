import { STACKS, setup } from "../scripts/wp.mjs";

export default async function globalSetup() {
  await setup(STACKS.test);
}
