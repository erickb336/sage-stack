#!/bin/bash
# Read-only access to the logs, metrics and alarms of one AWS project, for agents.
# You run it, not an agent:  bash cloud-access-aws.sh sample-shop us-east-1
# Run it again to add 180 days. Add --new-key for a new computer or a lost key.
set -uo pipefail
umask 077
PROJECT=${1:-} REGION=${2:-} MODE=${3:-} DAYS=180
CAN="logs:DescribeLogGroups logs:DescribeLogStreams logs:GetLogGroupFields logs:GetLogRecord logs:GetLogEvents logs:FilterLogEvents logs:StartQuery logs:StopQuery logs:GetQueryResults cloudwatch:DescribeAlarms cloudwatch:DescribeAlarmHistory cloudwatch:ListMetrics cloudwatch:GetMetricData cloudwatch:GetMetricStatistics"
CANNOT="logs:Unmask logs:PutLogEvents logs:DeleteLogGroup s3:GetObject dynamodb:GetItem secretsmanager:GetSecretValue ssm:GetParameter lambda:UpdateFunctionCode iam:CreateUser iam:CreateAccessKey"
T="" KEY="" KEY_ID=""

say() { printf '%s\n' "$@"; }
stop() { say "" "Stopped: $1" >&2; exit 1; }
again() { say "bash $0 $PROJECT $REGION${1:+ $1}"; }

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
  if [ "$KEY" = unsaved ]; then
    if delete_keys; then say "The new key was not saved here, so it was deleted in AWS."
    else say "The new key was not saved here, and it may still be in AWS."; fi
    say "To make a new one, run:  $(again --new-key)"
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

if ! [[ $PROJECT =~ ^[a-z0-9][a-z0-9-]{0,49}$ && $REGION =~ ^[a-z]{2}(-[a-z]+)+-[0-9]+$ && $MODE =~ ^(--new-key)?$ ]]; then
  say "Use: bash $0 <project> <Region> [--new-key]" "Example: bash $0 sample-shop us-east-1" "The project name has small letters, digits and hyphens." >&2
  exit 2
fi
command -v aws >/dev/null || stop "this computer has no aws command. Install the AWS CLI, version 2.32 or newer: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
NAME=$PROJECT-read
UNTIL=$(date -u -v+${DAYS}d +%Y-%m-%d 2>/dev/null || date -u -d "+$DAYS days" +%Y-%m-%d) || stop "the end date could not be worked out."
unset AWS_PROFILE AWS_DEFAULT_PROFILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
export AWS_PAGER=""

say "This gives agents read-only access to the logs, metrics and alarms of $PROJECT." \
  "First, your browser opens. Sign in, and choose the AWS project of $PROJECT." \
  "Nothing in AWS changes before you type yes."
T=$(mktemp -d) || stop "no temporary folder could be made."
own login || stop "the sign-in did not work. Nothing was changed. The AWS CLI must be version 2.32 or newer; this one is $(aws --version 2>&1)."
ACCOUNT=$(own sts get-caller-identity --query Account --output text) || stop "AWS did not say which project you chose. Nothing was changed."

if IDS=$(key_ids 2>"$T/error"); then USER_MADE=yes
elif grep -q NoSuchEntity "$T/error"; then USER_MADE="" IDS=""
else cat "$T/error" >&2; stop "AWS did not say if the user $NAME exists. Nothing was changed."; fi
HERE=$(aws configure get aws_access_key_id --profile "$NAME" 2>/dev/null) || HERE=""
if [ -z "$HERE" ] && aws configure list-profiles 2>/dev/null | grep -x -- "$NAME" >/dev/null; then HERE="another sign-in"; fi

if [ "$MODE" = --new-key ]; then PLAN=key
elif [ -n "$HERE" ] && printf '%s\n' $IDS | grep -x -- "$HERE" >/dev/null; then PLAN=renew
elif [ -n "$HERE" ]; then
  stop "this computer has a profile $NAME, but its key is not in the AWS project that you chose (account $ACCOUNT). Nothing was changed.
- You chose the wrong AWS project in the browser: run the same command again.
- The profile belongs to another project: run the command with another project name.
- It is an old key of $PROJECT: replace it with  $(again --new-key)"
elif [ -n "$IDS" ]; then
  stop "AWS has a key for $NAME, but this computer does not. This is normal on a new computer. Nothing was changed.
AWS shows a key only once, so make a new one:  $(again --new-key)
The old key then stops, also on another computer that uses it."
else PLAN=key; fi

say "" "AWS account $ACCOUNT, Region $REGION. This is what changes after your yes:"
if [ "$USER_MADE" ]; then say "- The user $NAME stays."; else say "- A new user, $NAME. It cannot sign in to the AWS console."; fi
say "- Its rights: read logs, metrics and alarms in $REGION, until $UNTIL (UTC). It can change nothing," \
  "  and it cannot read files, databases or secrets. It can read all that your service writes to its logs," \
  "  also the data of people."
if [ $PLAN = key ]; then
  if [ -n "$IDS" ]; then say "- Its old key is deleted. It stops on each computer that uses it."; fi
  say "- One new key, saved on this computer as the profile $NAME, as plain text in your AWS credentials file."
else say "- The key stays the same."; fi
say "To end the access at any time: open the AWS console, IAM, Users, $NAME. Deactivate its key, then delete the user."
printf '\nType yes to go on: '
read -r ANSWER || ANSWER=""
[ "$ANSWER" = yes ] || stop "you did not type yes. Nothing was changed."

RETRY="Run the same command again: it goes on from here."
if ! [ "$USER_MADE" ]; then
  own iam create-user --user-name "$NAME" >/dev/null && own iam wait user-exists --user-name "$NAME" || stop "AWS did not make the user. $RETRY"
fi
own iam put-user-policy --user-name "$NAME" --policy-name read-logs-and-metrics --policy-document \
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
  delete_keys || stop "AWS did not delete the old key. Run:  $(again --new-key)"
  KEY=unsaved
  PAIR=$(own iam create-access-key --user-name "$NAME" --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text) || stop "AWS did not make the key."
  KEY_ID=${PAIR%%[[:space:]]*}
  printf '%s\n%s\n\n\n' "$KEY_ID" "${PAIR##*[[:space:]]}" | aws configure --profile "$NAME" >/dev/null || stop "the key could not be saved on this computer."
  PAIR=""
  [ "$(aws configure get aws_access_key_id --profile "$NAME")" = "$KEY_ID" ] || stop "the key could not be saved on this computer."
  KEY=saved
fi
aws configure set region "$REGION" --profile "$NAME" || stop "the Region could not be saved on this computer. $RETRY"

first_read() { aws logs describe-log-groups --max-items 1 --profile "$NAME" >/dev/null 2>&1; }
if tries first_read; then say "" "Done. The first read with the profile $NAME worked."
else say "" "The access is set up, but the first read did not work yet. A new key can need some minutes." "Ask your agent to try it. If it still fails, run the same command again."; fi
say "Agents can read until $UNTIL. To add $DAYS days, run:  $(again)"
