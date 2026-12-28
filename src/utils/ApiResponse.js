export function sendResponse(res, statusCode, message, data = null) {
  const payload = {
    success: true,
    message,
    data: data ?? {},
  }
  return res.status(statusCode).json(payload)
}

