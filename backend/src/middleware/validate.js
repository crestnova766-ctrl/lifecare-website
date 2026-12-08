// validate(schema, source): parse req[source] with a zod schema; 400 with field errors on failure.
// Parsed values land on req.valid[source] (req.query is read-only in some Express versions, so never reassign it).
export const validate = (schema, source = "body") => (req, res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) {
    const fields = {};
    for (const issue of result.error.issues) fields[issue.path.join(".") || "_"] = issue.message;
    return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Please check the highlighted fields", fields } });
  }
  req.valid = { ...(req.valid || {}), [source]: result.data };
  if (source === "body") req.body = result.data;
  return next();
};

export default validate;
