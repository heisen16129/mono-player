import { createStorageBackendPlugin } from '../storage/backend';
export const {name,inject,apply} = createStorageBackendPlugin('sqlite');
