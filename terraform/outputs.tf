output "instance_id" {
  description = "EC2 instance ID"
  value       = aws_instance.app.id
}

output "public_ip" {
  description = "Public IPv4 address of the Mate Duel server"
  value       = aws_instance.app.public_ip
}

output "app_url" {
  description = "Live URL for Mate Duel"
  value       = var.domain_name != "" ? "https://${var.domain_name}" : "http://${aws_instance.app.public_ip}"
}

output "health_check_url" {
  description = "Health check endpoint"
  value       = var.domain_name != "" ? "https://${var.domain_name}/api/health" : "http://${aws_instance.app.public_ip}/api/health"
}
