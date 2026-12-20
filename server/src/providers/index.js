import { config } from '../config.js';
import { mockProvider } from './mock.js';
import { awsProvider } from './aws.js';

export function getProvider(name = config.provider) {
  return name === 'aws' ? awsProvider : mockProvider;
}
