export const samples = {
  A: ["DoS", "DDoS"],
  B: ["Port scanning", "OS fingerprinting"],
  C: ["Brute force", "HTTP flood"],
};
// The order matches the class IDs stored in flows.csv.gz.
export const labels = ["Normal", ...[0, 1].flatMap(i => Object.values(samples).map(pair => pair[i]))];
