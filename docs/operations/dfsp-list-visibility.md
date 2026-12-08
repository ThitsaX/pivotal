# DFSP List Visibility by Participant Group

web-outbound can show different DFSP lists to different groups of DFSPs, for example to keep
DFSPs in Friendly User Testing (FUT) out of the list that live DFSPs see.

It applies to all four DFSP list routes:

- `GET /dfsp-list-with-prefixes`
- `GET /dfsp-list-with-prefixes-by-usecase/{usecase}`
- `GET /dfsps-with-prefixes-and-count`
- `GET /dfsps-with-prefixes-and-count/{usecase}`

The list still comes from the prefix oracle as before. web-outbound filters it before returning
it, and the response format does not change. When nothing is configured, every caller gets the
full list, as before.

## How it works

1. Each DFSP belongs to one **participant group**. DFSPs listed in `PARTICIPANT_GROUPS` belong to
   the group they are listed under. Every other DFSP belongs to `PARTICIPANT_GROUP_DEFAULT`.
2. web-outbound works out the **caller's group** from the optional `fspiop-source` header:
   - header missing → default group
   - DFSP ID listed in `PARTICIPANT_GROUPS` → that group
   - DFSP ID not listed → default group
3. It returns only the DFSPs in the groups the caller's group may see. `PARTICIPANT_GROUP_VISIBILITY`
   sets that per group. A group without a rule sees only its own group.

DFSPs in the default group do not need to change anything. Only DFSPs placed in another group
send `fspiop-source`, and only if they need to see more than the default list.

## Configuration

Set on web-outbound (Helm `webOutbound.env`).

| Variable | Required | Format | Meaning |
|---|---|---|---|
| `PARTICIPANT_GROUPS` | No. Unset turns the feature off. | `group:dfsp,dfsp;group:dfsp` | DFSPs that are not in the default group. |
| `PARTICIPANT_GROUP_DEFAULT` | Yes, when `PARTICIPANT_GROUPS` is set | group name | Group for every DFSP not listed, and for callers without the header. |
| `PARTICIPANT_GROUP_VISIBILITY` | No | `group:group,group;group:group` | Which groups each group may see. A group without a rule sees only itself. |

Group names may contain letters, digits, `_` and `-`. DFSP IDs are matched exactly, including case,
so use the same spelling as in the prefix oracle.

web-outbound refuses to start if:

- `PARTICIPANT_GROUPS` is set without `PARTICIPANT_GROUP_DEFAULT`
- a DFSP is listed in more than one group
- a group is listed twice, or a listed group has the same name as the default group
- a visibility rule names a group that does not exist
- an entry is malformed (for example `fut:` with no members)

If `PARTICIPANT_GROUPS` is unset, the other two variables are ignored and the full list is returned
to everyone. Check the variable name carefully: a misspelt `PARTICIPANT_GROUPS` turns filtering off.

## Examples

DFSPs in the prefix oracle: `walletA`, `walletB`, `bankA` (live) and `walletC`, `bankC` (FUT).

### Live DFSPs must not see FUT DFSPs; FUT DFSPs see everyone

```yaml
PARTICIPANT_GROUPS: "fut:walletC,bankC"
PARTICIPANT_GROUP_DEFAULT: "live"
PARTICIPANT_GROUP_VISIBILITY: "fut:fut,live"
```

| Caller | Returned |
|---|---|
| No header | walletA, walletB, bankA |
| `fspiop-source: walletA` | walletA, walletB, bankA |
| `fspiop-source: walletC` | walletA, walletB, bankA, walletC, bankC |

### Each group sees only itself

```yaml
PARTICIPANT_GROUPS: "fut:walletC,bankC"
PARTICIPANT_GROUP_DEFAULT: "live"
```

| Caller | Returned |
|---|---|
| No header | walletA, walletB, bankA |
| `fspiop-source: walletC` | walletC, bankC |

## Deployment

1. Add the variables to `webOutbound.env` in the environment's values file.
2. Sync or upgrade the release. web-outbound reads the variables at startup, so the pods restart.
3. If the pods fail to start, check the web-outbound log for the configuration error.
4. Check the result:

   ```bash
   # Default list: must not contain the FUT DFSPs
   curl -s https://<web-outbound-host>/dfsp-list-with-prefixes

   # As a FUT DFSP: must contain the FUT DFSPs
   curl -s -H 'fspiop-source: walletC' https://<web-outbound-host>/dfsp-list-with-prefixes
   ```

5. Tell the DFSPs in the non-default group to send `fspiop-source` with their own DFSP ID on DFSP
   list calls. Nothing changes for other DFSPs.

## Moving a DFSP between groups

- **A FUT DFSP goes live:** remove it from `PARTICIPANT_GROUPS` and redeploy. It joins the default
  group and is visible to everyone.
- **Ending FUT entirely:** remove `PARTICIPANT_GROUPS`. Everyone sees the full list again.

DFSPs no longer need to be deactivated to keep them out of other DFSPs' lists.

## Limits

- This controls only which DFSPs appear in the list. It does not block transfers between groups.
- The `fspiop-source` header is taken as sent. A DFSP that sends another DFSP's ID sees that DFSP's
  list. That is acceptable for a display list, but this feature is not an access control.
