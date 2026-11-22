import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { ReviewError } from './format.mjs';
import { localRest } from './local-rest.mjs';

export const reviewBindingDirectory = () => {
  const isolated = process.env.SP_OKR_TEST_BINDINGS_DIR;
  if (process.env.NODE_ENV === 'test' && isolated && isAbsolute(isolated))
    return isolated;
  return join(homedir(), '.sp-project-okr');
};

export const localContext = () => {
  const home = homedir();
  const withAuthorization = async (method, ...args) => {
    let header;
    try {
      header = (await readFile(join(home, '.sp-api-header'), 'utf8')).trimEnd();
    } catch {
      throw new ReviewError('rest_token_unavailable');
    }
    const authorization = /^Authorization: (Bearer [^\s\x00-\x1f\x7f]+)$/.exec(
      header,
    )?.[1];
    if (!authorization) throw new ReviewError('rest_token_unavailable');
    return localRest(authorization)[method](...args);
  };
  return {
    directory: reviewBindingDirectory(),
    rest: {
      get: (...args) => withAuthorization('get', ...args),
      patch: (...args) => withAuthorization('patch', ...args),
    },
  };
};
