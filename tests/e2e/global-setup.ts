import { makeFixtures } from "../../scripts/make-fixtures";

export default async function globalSetup(): Promise<void> {
  await makeFixtures();
}
