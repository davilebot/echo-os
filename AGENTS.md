# Agent guidance

## GitHub Projects

- Use only a GitHub Project explicitly configured by the repository owner for
  this work. For persistent setup on this machine, the owner can store the
  project URL under `echoos.projectUrl` in repository-local Git config, which is
  not version-controlled. Read it with `git config --local --get echoos.projectUrl`.
  Never copy the target, credentials, or private card content into tracked files,
  public pull requests, issues, or comments.
- For substantive work, reuse the existing card if there is one. Otherwise, if
  authorized, create a draft item directly in the configured private project.
  Verify that the project is private before putting private work there. Never
  open a public issue for private work. Don't create cards for quick questions
  or brief clarifications.
- Update the card at meaningful transitions: **Todo** when queued, **In Progress**
  when work starts, **In Review** when ready for review, and **Done** only after
  the work is accepted. Opening a pull request is not acceptance.
- If the target is missing or unclear, or authentication or permissions are
  missing, report what's needed to the owner. Don't guess a target or post to
  another project, issue, or channel as a fallback.
