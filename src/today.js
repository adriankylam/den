// What the homepage's Pedigree card shows, for Kennel over the PedigreeHome entrypoint
// (src/worker.js), so no other app needs to know how Pedigree keeps its trees.

// { people, trees, pending }: people across every tree, and changes waiting for a reviewer.
export async function pedigreeToday(db) {
  const [people, pending] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(people), 0) AS n, COUNT(*) AS trees FROM trees').first(),
    db.prepare("SELECT COUNT(*) AS n FROM changesets WHERE status = 'pending'").first(),
  ]);
  return { people: Number(people && people.n) || 0, trees: Number(people && people.trees) || 0, pending: Number(pending && pending.n) || 0 };
}
