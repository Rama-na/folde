/**
 * Which outside services this build is connected to.
 *
 * With nothing configured, which is the default, the answer is none, and the browser
 * is told to refuse any connection that is not to this site. Each service adds only
 * its own addresses, and only when it has been set up.
 */
export interface Connections {
  connect: string[];
  script: string[];
  frame: string[];
}

export function allowedConnections(): Connections {
  return { connect: [], script: [], frame: [] };
}
