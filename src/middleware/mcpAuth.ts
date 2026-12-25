import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Validates incoming MCP endpoint requests using a Bearer token in the
 * Authorization header against process.env.MCP_AUTH_KEY with constant-time comparison.
 * Rejects immediately with 401 before any MCP processing or Grok API call occurs.
 */
export const requireMcpBearerAuth = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const configuredKey = (process.env.MCP_AUTH_KEY ?? '').trim();

  if (!configuredKey) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message:
          'Unauthorized: MCP_AUTH_KEY is not configured on the server. Set MCP_AUTH_KEY in environment secrets to enable external MCP access.',
      },
      id: null,
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: Missing or invalid Authorization Bearer header.',
      },
      id: null,
    });
    return;
  }

  const providedToken = authHeader.slice('Bearer '.length).trim();
  if (!providedToken || !constantTimeTokenMatch(providedToken, configuredKey)) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: Invalid MCP Bearer token.',
      },
      id: null,
    });
    return;
  }

  next();
};
