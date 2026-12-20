#!/usr/bin/env bash
# Creates the private S3 bucket and the DynamoDB table Andaaz Se needs.
# Usage:  AWS_REGION=ap-south-1 ./infra/setup-aws.sh my-unique-bucket-name
# Safe to re-run. Needs the AWS CLI configured (aws sts get-caller-identity must work).
set -euo pipefail
BUCKET="${1:?Usage: ./infra/setup-aws.sh <unique-bucket-name>}"
REGION="${AWS_REGION:-ap-south-1}"
TABLE="${DDB_TABLE:-AndaazRecipes}"

echo "Account: $(aws sts get-caller-identity --query Account --output text)   Region: $REGION"

echo "1/4 Creating private S3 bucket $BUCKET ..."
if [ "$REGION" = "us-east-1" ]; then
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" || true
else
  aws s3api create-bucket --bucket "$BUCKET" --region "$REGION" \
    --create-bucket-configuration "LocationConstraint=$REGION" || true
fi
aws s3api put-public-access-block --bucket "$BUCKET" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

echo "2/4 Expiring temporary transcription files after 1 day ..."
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration \
  '{"Rules":[{"ID":"expire-tmp","Status":"Enabled","Filter":{"Prefix":"tmp/"},"Expiration":{"Days":1}}]}'

echo "3/4 Creating DynamoDB table $TABLE ..."
aws dynamodb create-table --table-name "$TABLE" --region "$REGION" \
  --attribute-definitions AttributeName=familyId,AttributeType=S AttributeName=recipeId,AttributeType=S \
  --key-schema AttributeName=familyId,KeyType=HASH AttributeName=recipeId,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST >/dev/null 2>&1 || echo "   (table already exists)"

echo "4/4 Done. Put these in server/.env :"
echo "   PROVIDER=aws"
echo "   AWS_REGION=$REGION"
echo "   S3_BUCKET=$BUCKET"
echo "   STORAGE=s3"
echo "   RECIPE_STORE=dynamodb"
echo "   DDB_TABLE=$TABLE"
echo "Still to do by hand: enable a model in Bedrock and set BEDROCK_MODEL_ID (docs/AWS_SETUP.md, step 5)."
