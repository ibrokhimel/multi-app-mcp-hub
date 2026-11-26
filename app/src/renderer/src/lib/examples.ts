/** Starter prompts; `apps` are server ids shown as tags (only those that are connected are relevant). */
export const EXAMPLES: { apps: string[]; prompt: string }[] = [
  { apps: ['filesystem', 'reports'], prompt: 'Read the sample files in the sandbox and create a structured report called sprint-14-summary' },
  { apps: ['freecad', 'reports'], prompt: 'Get the current FreeCAD design and write a report with its dimensions and volume' },
  { apps: ['github', 'reports'], prompt: 'Find my newest GitHub repository and summarize it in a report' },
  { apps: [], prompt: 'Which applications are connected and what can they do?' },
];
