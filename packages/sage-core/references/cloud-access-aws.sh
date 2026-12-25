#!/bin/bash
# Read-only access to the logs, metrics and alarms of one AWS project, for agents.
# You run it, not an agent:  bash cloud-access-aws.sh sample-shop us-east-1
# Run it again to add 180 days. Add --new-key for a new computer or a lost key.
set -uo pipefail
set +xa # A shell that prints or exports each value would show the new key.
unset PAIR KEY_ID
umask 077
PROJECT=${1:-} REGION=${2:-} MODE=${3:-} DAYS=180
CAN="logs:DescribeLogGroups logs:DescribeLogStreams logs:GetLogGroupFields logs:GetLogRecord logs:GetLogEvents logs:FilterLogEvents logs:StartQuery logs:StopQuery logs:GetQueryResults cloudwatch:DescribeAlarms cloudwatch:DescribeAlarmHistory cloudwatch:ListMetrics cloudwatch:GetMetricData cloudwatch:GetMetricStatistics"
POLICY=read-logs-and-metrics
CANNOT="logs:Unmask logs:PutLogEvents logs:DeleteLogGroup s3:GetObject dynamodb:GetItem secretsmanager:GetSecretValue ssm:GetParameter lambda:UpdateFunctionCode iam:CreateUser iam:CreateAccessKey"
T="" KEY="" KEY_ID="" OLD=""

say() { printf '%s\n' "$@"; }
stop() { say "" "Stopped: $1" >&2; exit 1; }
SELF=$(printf %q "$0")
again() { say "bash $SELF $PROJECT $REGION${1:+ $1}"; }

# Your own sign-in lives only in the temporary folder $T, so no other program finds it.
own() {
  AWS_CONFIG_FILE="$T/config" AWS_SHARED_CREDENTIALS_FILE="$T/credentials" AWS_LOGIN_CACHE_DIRECTORY="$T/login" \
    aws "$@" --profile setup --region "$REGION"
}
key_ids() { own iam list-access-keys --user-name "$NAME" --query 'AccessKeyMetadata[].AccessKeyId' --output text; }
delete_keys() {
  local ids id
  ids=${KEY_ID:-$(key_ids)} || return 1
  for id in $ids; do own iam delete-access-key --user-name "$NAME" --access-key-id "$id" || return 1; done
}

finish() {
  local code=$?
  trap '' INT TERM HUP
  trap - EXIT
  if [ "$OLD" ]; then say "$OLD"; fi
  if [ "$KEY" = unsaved ]; then
    if delete_keys; then say "The new key was not saved here, so it was deleted in AWS."
    else say "The new key was not saved here, and it may still be in AWS."; fi
  fi
  if [ "$OLD$KEY" ]; then say "To make a new key, run:  $(again --new-key)"
  elif [ "$code" -gt 128 ]; then say "To go on, run the same command again."; fi
  if [ -n "$T" ]; then
    own logout >/dev/null 2>&1
    rm -rf "$T"
    say "Your sign-in for this setup has ended."
  fi
  exit "$code"
}
trap finish EXIT
trap '' PIPE
trap 'say "" Stopped.; exit 129' HUP
trap 'say "" Stopped.; exit 130' INT
trap 'say "" Stopped.; exit 143' TERM

usage() { say "$1" "Use: bash $SELF <project> <Region> [--new-key]" "Example: bash $SELF sample-shop us-east-1" >&2; exit 2; }
[[ $PROJECT =~ ^[a-z0-9][a-z0-9-]{0,49}$ ]] || usage "The first word must be the project name: small letters, digits and hyphens, 50 at most."
[[ $REGION =~ ^[a-z]{2}(-[a-z]+)+-[0-9]+$ ]] || usage "The second word must be the Region's code, such as us-east-1, and not its name."
[[ $MODE =~ ^(--new-key)?$ ]] || usage "The third word can only be --new-key."
command -v aws >/dev/null || stop "this computer has no aws command. Install the AWS CLI, version 2.32 or newer: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
NAME=$PROJECT-read
UNTIL=$(date -u -v+${DAYS}d +%Y-%m-%d 2>/dev/null || date -u -d "+$DAYS days" +%Y-%m-%d) || stop "the end date could not be worked out."
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_REGION AWS_DEFAULT_REGION AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
export AWS_PAGER=""

say "This gives agents read-only access to the logs, metrics and alarms of the AWS project (account) of $PROJECT." \
  "First, your browser opens. Sign in, and choose the AWS project of $PROJECT." \
  "Nothing in AWS changes before you type yes."
T=$(mktemp -d) || stop "no temporary folder could be made."
# With no terminal to ask in, "aws login" leaves out its own questions, such as the offer to add a server to your agents.
own login </dev/null || stop "the sign-in did not work. Nothing was changed. The AWS CLI must be version 2.32 or newer; this one is $(aws --version 2>&1)."
ACCOUNT=$(own sts get-caller-identity --query Account --output text) || stop "AWS did not say which project you chose. Nothing was changed."

if IDS=$(key_ids 2>"$T/error"); then USER_MADE=yes
elif grep -q NoSuchEntity "$T/error"; then USER_MADE="" IDS=""
else cat "$T/error" >&2; stop "AWS did not say if the user $NAME exists. Nothing was changed."; fi

# A user that this file made has one inline policy. After a first run that stopped early, it has no policy and no key yet.
if [ "$USER_MADE" ]; then
  INLINE=$(own iam list-user-policies --user-name "$NAME" --query 'PolicyNames[]' --output text) &&
    ATTACHED=$(own iam list-attached-user-policies --user-name "$NAME" --query 'AttachedPolicies[].PolicyName' --output text) &&
    GROUPS_IN=$(own iam list-groups-for-user --user-name "$NAME" --query 'Groups[].GroupName' --output text) ||
    stop "AWS did not say which rights the user $NAME has. Nothing was changed. Run the same command again."
  if [ -n "$ATTACHED$GROUPS_IN" ] || { [ "$INLINE" != $POLICY ] && [ -n "$INLINE$IDS" ]; }; then
    stop "AWS has a user $NAME already, and it is not as this file makes it: it has other rights or a key of its own. A live service can use it. Nothing was changed.
Run the command with another project name, for example $PROJECT-logs. The user is then $PROJECT-logs-read."
  fi
fi

# The key that this computer has under the same name now.
HERE=$(aws configure get aws_access_key_id --profile "$NAME" 2>/dev/null) || HERE=""
OTHER_NAME="- You need both: run the command with another project name.
- You do not need what this computer has: remove the profile $NAME from your AWS files (~/.aws/config and ~/.aws/credentials), then run the command again."
if [ -z "$HERE" ] && aws configure list-profiles 2>/dev/null | grep -x -- "$NAME" >/dev/null; then
  stop "this computer has a profile $NAME with no key in it, so it can be another sign-in. Nothing was changed.
$OTHER_NAME"
fi
REPLACES=""
if [ -n "$HERE" ] && ! printf '%s\n' $IDS | grep -x -- "$HERE" >/dev/null; then
  KEY_ACCOUNT=$(own sts get-access-key-info --access-key-id "$HERE" --query Account --output text 2>/dev/null) || KEY_ACCOUNT=""
  if [ -n "$KEY_ACCOUNT" ] && [ "$KEY_ACCOUNT" != "$ACCOUNT" ]; then
    stop "this computer has a key for $NAME from another AWS account, $KEY_ACCOUNT. You chose account $ACCOUNT. Nothing was changed.
- You chose the wrong AWS project in the browser: run the same command again.
$OTHER_NAME"
  fi
  REPLACES="- The key that this computer has now for $NAME is replaced here, and this computer cannot get it back. It is not a key of this user in AWS${KEY_ACCOUNT:+, but it is from this account}."
  [ "$KEY_ACCOUNT" ] || REPLACES="$REPLACES AWS did not say which account it is from: it can be the key of another project."
fi

if [ "$MODE" = --new-key ]; then PLAN=key
elif [ -n "$REPLACES" ]; then
  stop "this computer has a key for $NAME, but the user $NAME in the AWS project that you chose (account $ACCOUNT) does not have it. Nothing was changed.
- You chose the wrong AWS project in the browser: run the same command again.
- The key belongs to another project: run the command with another project name.
- It is an old key of $PROJECT: replace it with  $(again --new-key)"
elif [ -n "$HERE" ]; then PLAN=renew
elif [ -n "$IDS" ]; then
  stop "AWS has a key for $NAME, but this computer does not. This is normal on a new computer. Nothing was changed.
AWS shows a key only once, so make a new one:  $(again --new-key)
The old key then stops, also on another computer that uses it."
else PLAN=key; fi

say "" "AWS account $ACCOUNT, Region $REGION. This is what changes after your yes:"
if [ "$USER_MADE" ]; then say "- The user $NAME stays."; else say "- A new user, $NAME. It cannot sign in to the AWS console."; fi
say "- Its rights: read all logs, metrics and alarms of this AWS account in $REGION, also those of other apps in it," \
  "  until $UNTIL (UTC). It can change nothing, and it cannot read files, databases or secrets." \
  "  It can read all that your services write to their logs, also the data of people."
if [ $PLAN = key ]; then
  if [ -n "$IDS" ]; then say "- Its old key is deleted. It stops on each computer that uses it."; fi
  if [ -n "$REPLACES" ]; then say "$REPLACES"; fi
  if [ -n "$HERE" ] && [ -z "$REPLACES" ]; then say "- The key that this computer has now for $NAME is that old key: it is replaced here."; fi
  say "- One new key, saved on this computer as the profile $NAME, as plain text in your AWS credentials file."
else say "- The key stays the same."; fi
say "To end the access at any time: open the AWS console, IAM, Users, $NAME. Deactivate its key, then delete the user."
printf '\nType yes to go on: '
read -r ANSWER || ANSWER=""
[ "$ANSWER" = yes ] || stop "you did not type yes. Nothing was changed."

RETRY="Run the same command again: it goes on from here."
if ! [ "$USER_MADE" ]; then
  # Not with >/dev/null: a stop during a redirected function loses its text too.
  MADE=$(own iam create-user --user-name "$NAME") && own iam wait user-exists --user-name "$NAME" || stop "AWS did not make the user. $RETRY"
fi
own iam put-user-policy --user-name "$NAME" --policy-name $POLICY --policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["'"${CAN// /\",\"}"'"],"Resource":"*","Condition":{"StringEquals":{"aws:RequestedRegion":"'"$REGION"'"},"DateLessThan":{"aws:CurrentTime":"'"$UNTIL"'T00:00:00Z"}}}]}' \
  || stop "AWS did not set the rights. $RETRY"

# AWS's policy simulator answers what the user may do. It runs none of the actions.
decisions() {
  own iam simulate-principal-policy --policy-source-arn "arn:aws:iam::$ACCOUNT:user/$NAME" --action-names "$@" \
    --context-entries "ContextKeyName=aws:RequestedRegion,ContextKeyValues=$REGION,ContextKeyType=string" \
    "ContextKeyName=aws:CurrentTime,ContextKeyValues=$(date -u +%Y-%m-%dT%H:%M:%SZ),ContextKeyType=date" \
    --query 'EvaluationResults[].EvalDecision' --output text
}
rights_are_right() {
  local can cannot
  can=$(decisions $CAN) && cannot=$(decisions $CANNOT) || return 1
  [ "$(printf '%s\n' $can | grep -cx allowed)" = "$(printf '%s\n' $CAN | grep -c .)" ] &&
    [ "$(printf '%s\n' $cannot | grep -cxE 'implicitDeny|explicitDeny')" = "$(printf '%s\n' $CANNOT | grep -c .)" ]
}
# AWS can need some seconds to know a new user, right or key.
tries() { local n; for n in 1 2 3 4 5 6; do "$@" && return 0; sleep 3; done; return 1; }
tries rights_are_right || stop "the test of the rights failed: $NAME can do too much or too little, or AWS did not answer. No new key was made. $RETRY If it fails again, delete the user $NAME in IAM, and tell your agent."

if [ $PLAN = key ]; then
  if [ -n "$IDS" ]; then OLD="The old key of $NAME may be deleted in AWS now. If it is, it works on no computer."; fi
  delete_keys || stop "AWS did not say that the old key is deleted."
  if [ -n "$IDS" ]; then OLD="The old key of $NAME is deleted in AWS. It works on no computer."; fi
  KEY=unsaved
  PAIR=$(own iam create-access-key --user-name "$NAME" --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text) || stop "AWS did not make the key."
  [[ $PAIR =~ ^AKIA[A-Z0-9]+[[:space:]]+[^[:space:]]+$ ]] || stop "AWS did not give the new key."
  KEY_ID=${PAIR%%[[:space:]]*}
  printf '%s\n%s\n\n\n' "$KEY_ID" "${PAIR##*[[:space:]]}" | aws configure --profile "$NAME" >/dev/null || stop "the key could not be saved on this computer."
  PAIR=""
  [ "$(aws configure get aws_access_key_id --profile "$NAME")" = "$KEY_ID" ] || stop "the key could not be saved on this computer."
  KEY="" OLD=""
fi
aws configure set region "$REGION" --profile "$NAME" || stop "the Region could not be saved on this computer. $RETRY"

first_read() { aws logs describe-log-groups --max-items 1 --profile "$NAME" >/dev/null 2>&1; }
if tries first_read; then say "" "Done. The first read with the profile $NAME worked."
else say "" "The access is set up, but the first read did not work yet. A new key can need some minutes." "Ask your agent to try it. If it still fails, run the same command again."; fi
say "Agents can read until $UNTIL. To add $DAYS days, ask your agent for the line that does it for $PROJECT in $REGION."
