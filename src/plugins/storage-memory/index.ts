import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { createStorageBackendPlugin } from '../storage/backend';
export const {name,apply} = createStorageBackendPlugin('memory');
export const inject = clientInject(monoClientPackage);
