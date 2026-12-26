export interface ClientDependency {
  serviceId: string;
  version?: string;
  optional?: boolean;
  host?: boolean;
}
export interface ClientPackage {
  mono?: { client?: { inject?: Array<string | ClientDependency> } };
}
export function clientInject(pkg: ClientPackage): string[];
