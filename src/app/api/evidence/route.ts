import { db } from "@/db";
import { measuredSkills } from "@/db/repo";

/** The numbers behind the evidence page, for anyone who wants to check them. */
export async function GET() {
  return Response.json({ skills: measuredSkills(db()) });
}
