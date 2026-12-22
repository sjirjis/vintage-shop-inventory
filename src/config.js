// Defaults for local use. When published, set the same names as Worker variables.
export const config = (env = {}) => ({
  home: env.HOMEPAGE_URL || 'http://localhost:4310/',
  upwork: env.UPWORK_URL || 'https://www.upwork.com/freelancers/~01fefd062f114e8558',
});
